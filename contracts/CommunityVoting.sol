// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ICommunityVotingERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice BNB Smart Chain Testnet voting contract with exact owner-funded rewards.
contract CommunityVoting {
    uint256 public constant contractVersion = 3;
    uint64 public constant VOTING_DURATION = 72 hours;
    uint8 private constant CLOSE_REWARD_POOL_EXHAUSTED = 1;
    uint8 private constant CLOSE_DURATION_ELAPSED = 2;
    uint8 private constant CLOSE_UNDERFUNDED = 3;

    struct Campaign {
        bool exists;
        bool enabled;
        uint64 startsAt;
        uint64 endsAt;
        uint64 closedAt;
        uint32 maxRewardedVotes;
        uint32 rewardedVotes;
        uint32 yesVotes;
        uint32 noVotes;
        uint8 closureReason;
        ICommunityVotingERC20 rewardToken;
        address fundingOwner;
        uint256 rewardAllocation;
        uint256 rewardPerVote;
        uint256 rewardPaid;
        uint256 remainingReward;
    }

    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant VOTE_TYPEHASH =
        keccak256("VotePermit(bytes32 campaignId,address voter,bool support,uint64 deadline)");
    bytes32 private constant NAME_HASH = keccak256("AirdropLaunchpadCommunityVoting");
    bytes32 private constant VERSION_HASH = keccak256("1");
    uint256 private constant SECP256K1_HALF_ORDER =
        0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    address public owner;
    address public voteAuthorizer;
    bool public paused;
    uint256 private reentrancyState = 1;
    mapping(bytes32 => Campaign) private campaigns;
    mapping(bytes32 => mapping(address => bool)) public hasVoted;
    mapping(address => uint256) public reservedRewardByToken;

    event CampaignConfigured(
        bytes32 indexed campaignId,
        uint64 startsAt,
        uint64 endsAt,
        uint32 maxRewardedVotes,
        bool enabled,
        address rewardToken,
        address fundingOwner,
        uint256 rewardAllocation,
        uint256 rewardPerVote
    );
    event RewardPoolFunded(bytes32 indexed campaignId, address indexed rewardToken, address indexed fundingOwner, uint256 amount);
    event VoteCast(bytes32 indexed campaignId, address indexed voter, bool support, uint64 timestamp);
    event VoteRewardPaid(bytes32 indexed campaignId, address indexed voter, address indexed rewardToken, uint256 amount);
    event CampaignClosed(bytes32 indexed campaignId, uint64 closedAt, uint8 reason, uint32 yesVotes, uint32 noVotes);
    event RewardRemainderReturned(bytes32 indexed campaignId, address indexed fundingOwner, address indexed rewardToken, uint256 amount);
    event VoteAuthorizerChanged(address indexed authorizer);
    event PausedChanged(bool paused);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error Unauthorized();
    error InvalidAddress();
    error InvalidCampaign();
    error CampaignAlreadyStarted();
    error CampaignNotOpen();
    error AlreadyVoted();
    error RewardPoolExhausted();
    error InvalidPermit();
    error InvalidSignature();
    error ContractPaused();
    error UnsupportedChain();
    error InvalidRewardFunding();
    error TokenTransferFailed();
    error UnsupportedToken();
    error CampaignNotClosed();
    error NoRewardRemainder();
    error ReservedFunds();
    error ReentrantCall();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier nonReentrant() {
        if (reentrancyState != 1) revert ReentrantCall();
        reentrancyState = 2;
        _;
        reentrancyState = 1;
    }

    constructor(address initialOwner, address initialVoteAuthorizer) {
        if (block.chainid != 97) revert UnsupportedChain();
        if (initialOwner == address(0) || initialVoteAuthorizer == address(0)) revert InvalidAddress();
        owner = initialOwner;
        voteAuthorizer = initialVoteAuthorizer;
    }

    function activateCampaign(
        bytes32 campaignId,
        uint32 maxRewardedVotes,
        address rewardToken,
        address fundingOwner,
        uint256 rewardAllocation,
        uint256 rewardPerVote
    ) external onlyOwner nonReentrant {
        if (paused) revert ContractPaused();
        if (
            campaignId == bytes32(0)
                || maxRewardedVotes == 0
                || rewardToken == address(0)
                || rewardToken.code.length == 0
                || fundingOwner == address(0)
                || fundingOwner == address(this)
                || rewardPerVote == 0
                || rewardAllocation == 0
                || rewardAllocation / rewardPerVote != maxRewardedVotes
        ) revert InvalidCampaign();
        Campaign storage campaign = campaigns[campaignId];
        if (campaign.exists) {
            revert CampaignAlreadyStarted();
        }

        ICommunityVotingERC20 token = ICommunityVotingERC20(rewardToken);
        uint256 contractBalanceBefore = token.balanceOf(address(this));
        _safeTransferFromExact(token, fundingOwner, rewardAllocation, contractBalanceBefore);
        uint64 startsAt = uint64(block.timestamp);
        uint64 endsAt = startsAt + VOTING_DURATION;
        campaign.exists = true;
        campaign.enabled = true;
        campaign.startsAt = startsAt;
        campaign.endsAt = endsAt;
        campaign.maxRewardedVotes = maxRewardedVotes;
        campaign.rewardToken = token;
        campaign.fundingOwner = fundingOwner;
        campaign.rewardAllocation = rewardAllocation;
        campaign.rewardPerVote = rewardPerVote;
        campaign.remainingReward = rewardAllocation;
        reservedRewardByToken[rewardToken] += rewardAllocation;
        emit RewardPoolFunded(campaignId, rewardToken, fundingOwner, rewardAllocation);
        emit CampaignConfigured(
            campaignId,
            startsAt,
            endsAt,
            maxRewardedVotes,
            true,
            rewardToken,
            fundingOwner,
            rewardAllocation,
            rewardPerVote
        );
    }

    function castVote(
        bytes32 campaignId,
        bool support,
        uint64 deadline,
        bytes calldata signature
    ) external nonReentrant {
        if (paused) revert ContractPaused();
        Campaign storage campaign = campaigns[campaignId];
        if (
            !campaign.exists
                || !campaign.enabled
                || block.timestamp < campaign.startsAt
                || block.timestamp >= campaign.endsAt
        ) revert CampaignNotOpen();
        if (campaign.rewardedVotes >= campaign.maxRewardedVotes) revert RewardPoolExhausted();
        if (hasVoted[campaignId][msg.sender]) revert AlreadyVoted();
        if (block.timestamp > deadline) revert InvalidPermit();

        bytes32 structHash = keccak256(
            abi.encode(VOTE_TYPEHASH, campaignId, msg.sender, support, deadline)
        );
        bytes32 domainSeparator = keccak256(
            abi.encode(DOMAIN_TYPEHASH, NAME_HASH, VERSION_HASH, block.chainid, address(this))
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
        if (_recover(digest, signature) != voteAuthorizer) revert InvalidSignature();

        if (campaign.remainingReward < campaign.rewardPerVote) {
            _closeCampaign(campaignId, campaign, CLOSE_REWARD_POOL_EXHAUSTED);
            return;
        }
        if (campaign.rewardToken.balanceOf(address(this)) < reservedRewardByToken[address(campaign.rewardToken)]) {
            paused = true;
            emit PausedChanged(true);
            _closeCampaign(campaignId, campaign, CLOSE_UNDERFUNDED);
            return;
        }

        hasVoted[campaignId][msg.sender] = true;
        campaign.rewardedVotes += 1;
        if (support) campaign.yesVotes += 1;
        else campaign.noVotes += 1;
        campaign.remainingReward -= campaign.rewardPerVote;
        campaign.rewardPaid += campaign.rewardPerVote;
        reservedRewardByToken[address(campaign.rewardToken)] -= campaign.rewardPerVote;
        _safeTransferExact(campaign.rewardToken, msg.sender, campaign.rewardPerVote);

        emit VoteCast(campaignId, msg.sender, support, uint64(block.timestamp));
        emit VoteRewardPaid(campaignId, msg.sender, address(campaign.rewardToken), campaign.rewardPerVote);
        if (campaign.rewardedVotes >= campaign.maxRewardedVotes || campaign.remainingReward < campaign.rewardPerVote) {
            _closeCampaign(campaignId, campaign, CLOSE_REWARD_POOL_EXHAUSTED);
        }
    }

    function getCampaign(bytes32 campaignId)
        external
        view
        returns (
            bool exists,
            bool enabled,
            uint64 startsAt,
            uint64 endsAt,
            uint64 closedAt,
            uint32 maxRewardedVotes,
            uint32 rewardedVotes,
            uint32 yesVotes,
            uint32 noVotes,
            uint8 closureReason,
            address rewardToken,
            address fundingOwner,
            uint256 rewardAllocation,
            uint256 rewardPerVote,
            uint256 rewardPaid,
            uint256 remainingReward
        )
    {
        Campaign storage campaign = campaigns[campaignId];
        return (
            campaign.exists,
            campaign.enabled,
            campaign.startsAt,
            campaign.endsAt,
            campaign.closedAt,
            campaign.maxRewardedVotes,
            campaign.rewardedVotes,
            campaign.yesVotes,
            campaign.noVotes,
            campaign.closureReason,
            address(campaign.rewardToken),
            campaign.fundingOwner,
            campaign.rewardAllocation,
            campaign.rewardPerVote,
            campaign.rewardPaid,
            campaign.remainingReward
        );
    }

    function closeCampaign(bytes32 campaignId) external {
        Campaign storage campaign = campaigns[campaignId];
        if (!campaign.exists || !campaign.enabled) revert CampaignNotOpen();
        if (campaign.rewardedVotes >= campaign.maxRewardedVotes || campaign.remainingReward < campaign.rewardPerVote) {
            _closeCampaign(campaignId, campaign, CLOSE_REWARD_POOL_EXHAUSTED);
            return;
        }
        if (block.timestamp < campaign.endsAt) revert CampaignNotClosed();
        _closeCampaign(campaignId, campaign, CLOSE_DURATION_ELAPSED);
    }

    function closeIfUnderfunded(bytes32 campaignId) external {
        Campaign storage campaign = campaigns[campaignId];
        if (!campaign.exists || !campaign.enabled) revert CampaignNotOpen();
        if (campaign.rewardToken.balanceOf(address(this)) >= reservedRewardByToken[address(campaign.rewardToken)]) {
            revert InvalidRewardFunding();
        }
        paused = true;
        emit PausedChanged(true);
        _closeCampaign(campaignId, campaign, CLOSE_UNDERFUNDED);
    }

    function withdrawUnusedReward(bytes32 campaignId) external nonReentrant {
        Campaign storage campaign = campaigns[campaignId];
        if (!campaign.exists || msg.sender != campaign.fundingOwner) revert Unauthorized();
        if (campaign.enabled) {
            if (campaign.rewardedVotes >= campaign.maxRewardedVotes || campaign.remainingReward < campaign.rewardPerVote) {
                _closeCampaign(campaignId, campaign, CLOSE_REWARD_POOL_EXHAUSTED);
            } else if (block.timestamp >= campaign.endsAt) {
                _closeCampaign(campaignId, campaign, CLOSE_DURATION_ELAPSED);
            } else {
                revert CampaignNotClosed();
            }
        }
        uint256 amount = campaign.remainingReward;
        if (amount == 0) revert NoRewardRemainder();
        campaign.remainingReward = 0;
        reservedRewardByToken[address(campaign.rewardToken)] -= amount;
        _safeTransferExact(campaign.rewardToken, campaign.fundingOwner, amount);
        emit RewardRemainderReturned(campaignId, campaign.fundingOwner, address(campaign.rewardToken), amount);
    }

    function setVoteAuthorizer(address nextAuthorizer) external onlyOwner {
        if (nextAuthorizer == address(0)) revert InvalidAddress();
        voteAuthorizer = nextAuthorizer;
        emit VoteAuthorizerChanged(nextAuthorizer);
    }

    function setPaused(bool nextPaused) external onlyOwner {
        paused = nextPaused;
        emit PausedChanged(nextPaused);
    }

    function recoverUnreservedToken(address tokenAddress, address recipient, uint256 amount) external onlyOwner nonReentrant {
        if (!paused) revert ContractPaused();
        if (tokenAddress == address(0) || recipient == address(0) || tokenAddress.code.length == 0) revert InvalidAddress();
        ICommunityVotingERC20 token = ICommunityVotingERC20(tokenAddress);
        uint256 balance = token.balanceOf(address(this));
        uint256 reserved = reservedRewardByToken[tokenAddress];
        if (balance < reserved || amount > balance - reserved) revert ReservedFunds();
        _safeTransferExact(token, recipient, amount);
    }

    function transferOwnership(address nextOwner) external onlyOwner {
        if (nextOwner == address(0)) revert InvalidAddress();
        address previousOwner = owner;
        owner = nextOwner;
        emit OwnershipTransferred(previousOwner, nextOwner);
    }

    function _closeCampaign(bytes32 campaignId, Campaign storage campaign, uint8 reason) private {
        if (!campaign.enabled) return;
        campaign.enabled = false;
        campaign.closedAt = uint64(block.timestamp);
        campaign.closureReason = reason;
        emit CampaignClosed(campaignId, campaign.closedAt, reason, campaign.yesVotes, campaign.noVotes);
    }

    function _safeTransferFromExact(
        ICommunityVotingERC20 token,
        address from,
        uint256 amount,
        uint256 contractBalanceBefore
    ) private {
        uint256 ownerBalanceBefore = token.balanceOf(from);
        (bool success, bytes memory result) = address(token).call(
            abi.encodeWithSelector(token.transferFrom.selector, from, address(this), amount)
        );
        if (!success || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenTransferFailed();
        uint256 ownerBalanceAfter = token.balanceOf(from);
        uint256 contractBalanceAfter = token.balanceOf(address(this));
        if (
            ownerBalanceBefore < ownerBalanceAfter
                || ownerBalanceBefore - ownerBalanceAfter != amount
                || contractBalanceAfter < contractBalanceBefore
                || contractBalanceAfter - contractBalanceBefore != amount
        ) revert UnsupportedToken();
    }

    function _safeTransferExact(ICommunityVotingERC20 token, address recipient, uint256 amount) private {
        uint256 contractBalanceBefore = token.balanceOf(address(this));
        uint256 recipientBalanceBefore = token.balanceOf(recipient);
        (bool success, bytes memory result) = address(token).call(
            abi.encodeWithSelector(token.transfer.selector, recipient, amount)
        );
        if (!success || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenTransferFailed();
        uint256 contractBalanceAfter = token.balanceOf(address(this));
        uint256 recipientBalanceAfter = token.balanceOf(recipient);
        if (
            contractBalanceBefore < contractBalanceAfter
                || contractBalanceBefore - contractBalanceAfter != amount
                || recipientBalanceAfter < recipientBalanceBefore
                || recipientBalanceAfter - recipientBalanceBefore != amount
        ) revert UnsupportedToken();
    }

    function _recover(bytes32 digest, bytes calldata signature) private pure returns (address signer) {
        if (signature.length != 65) revert InvalidSignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        if (uint256(s) > SECP256K1_HALF_ORDER) revert InvalidSignature();
        if (v < 27) v += 27;
        if (v != 27 && v != 28) revert InvalidSignature();
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert InvalidSignature();
    }
}
