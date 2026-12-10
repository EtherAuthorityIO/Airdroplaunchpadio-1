// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Testnet-only community voting primitive. It never transfers tokens.
contract CommunityVoting {
    struct Campaign {
        bool exists;
        bool enabled;
        uint64 startsAt;
        uint64 endsAt;
        uint32 minimumParticipation;
        uint32 positiveVoteTarget;
        uint32 yesVotes;
        uint32 noVotes;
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
    mapping(bytes32 => Campaign) private campaigns;
    mapping(bytes32 => mapping(address => bool)) public hasVoted;

    event CampaignConfigured(
        bytes32 indexed campaignId,
        uint64 startsAt,
        uint64 endsAt,
        uint32 minimumParticipation,
        uint32 positiveVoteTarget,
        bool enabled
    );
    event VoteCast(bytes32 indexed campaignId, address indexed voter, bool support, uint64 timestamp);
    event VoteAuthorizerChanged(address indexed authorizer);
    event PausedChanged(bool paused);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error Unauthorized();
    error InvalidAddress();
    error InvalidCampaign();
    error CampaignAlreadyStarted();
    error CampaignNotOpen();
    error AlreadyVoted();
    error InvalidPermit();
    error InvalidSignature();
    error ContractPaused();
    error UnsupportedChain();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor(address initialOwner, address initialVoteAuthorizer) {
        if (block.chainid != 97) revert UnsupportedChain();
        if (initialOwner == address(0) || initialVoteAuthorizer == address(0)) revert InvalidAddress();
        owner = initialOwner;
        voteAuthorizer = initialVoteAuthorizer;
    }

    function configureCampaign(
        bytes32 campaignId,
        uint64 startsAt,
        uint64 endsAt,
        uint32 minimumParticipation,
        uint32 positiveVoteTarget,
        bool enabled
    ) external onlyOwner {
        if (
            campaignId == bytes32(0)
                || endsAt <= startsAt
                || minimumParticipation == 0
                || positiveVoteTarget == 0
        ) revert InvalidCampaign();

        Campaign storage campaign = campaigns[campaignId];
        if (campaign.exists && (block.timestamp >= campaign.startsAt || campaign.yesVotes + campaign.noVotes > 0)) {
            revert CampaignAlreadyStarted();
        }

        campaign.exists = true;
        campaign.enabled = enabled;
        campaign.startsAt = startsAt;
        campaign.endsAt = endsAt;
        campaign.minimumParticipation = minimumParticipation;
        campaign.positiveVoteTarget = positiveVoteTarget;

        emit CampaignConfigured(
            campaignId,
            startsAt,
            endsAt,
            minimumParticipation,
            positiveVoteTarget,
            enabled
        );
    }

    function castVote(
        bytes32 campaignId,
        bool support,
        uint64 deadline,
        bytes calldata signature
    ) external {
        if (paused) revert ContractPaused();
        Campaign storage campaign = campaigns[campaignId];
        if (
            !campaign.exists
                || !campaign.enabled
                || block.timestamp < campaign.startsAt
                || block.timestamp >= campaign.endsAt
        ) revert CampaignNotOpen();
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

        hasVoted[campaignId][msg.sender] = true;
        if (support) campaign.yesVotes += 1;
        else campaign.noVotes += 1;

        emit VoteCast(campaignId, msg.sender, support, uint64(block.timestamp));
    }

    function getCampaign(bytes32 campaignId)
        external
        view
        returns (
            bool exists,
            bool enabled,
            uint64 startsAt,
            uint64 endsAt,
            uint32 minimumParticipation,
            uint32 positiveVoteTarget,
            uint32 yesVotes,
            uint32 noVotes
        )
    {
        Campaign storage campaign = campaigns[campaignId];
        return (
            campaign.exists,
            campaign.enabled,
            campaign.startsAt,
            campaign.endsAt,
            campaign.minimumParticipation,
            campaign.positiveVoteTarget,
            campaign.yesVotes,
            campaign.noVotes
        );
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

    function transferOwnership(address nextOwner) external onlyOwner {
        if (nextOwner == address(0)) revert InvalidAddress();
        address previousOwner = owner;
        owner = nextOwner;
        emit OwnershipTransferred(previousOwner, nextOwner);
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
