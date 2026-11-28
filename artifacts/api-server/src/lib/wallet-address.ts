import { getBlockchainNetwork } from "./blockchain";

function decodeBase58Length(value: string): number | null {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let number = 0n;
  for (const character of value) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) return null;
    number = number * 58n + BigInt(digit);
  }
  let byteLength = 0;
  while (number > 0n) {
    byteLength += 1;
    number >>= 8n;
  }
  return byteLength + (value.match(/^1*/)?.[0].length ?? 0);
}

export function isValidWalletAddress(networkId: string, value: string): boolean {
  const network = getBlockchainNetwork(networkId);
  if (!network) return false;
  const address = value.trim();
  switch (network.family) {
    case "evm":
      return /^0x[a-fA-F0-9]{40}$/.test(address);
    case "solana":
      return /^[1-9A-HJ-NP-Za-km-z]+$/.test(address) && decodeBase58Length(address) === 32;
    case "tron":
      return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
    case "bitcoin_utxo":
      if (/^bc1/i.test(address)) {
        return (address === address.toLowerCase() || address === address.toUpperCase())
          && /^bc1[acdefghjklmnpqrstuvwxyz023456789]{11,71}$/i.test(address);
      }
      return /^(?:[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(address);
    case "stellar":
      return /^G[A-Z2-7]{55}$/.test(address);
    case "near":
      return address.length <= 64 && (
        /^[a-f0-9]{64}$/.test(address)
        || /^[a-z0-9]+(?:[-._][a-z0-9]+)*$/.test(address)
      );
    default:
      return false;
  }
}

export function walletAddressIdentity(networkId: string, value: string): string {
  const network = getBlockchainNetwork(networkId);
  if (network?.family === "evm" || (network?.id === "bitcoin" && /^bc1/i.test(value))) {
    return value.toLowerCase();
  }
  return value;
}

export function walletAddressesEqual(networkId: string, left: string, right: string): boolean {
  return walletAddressIdentity(networkId, left) === walletAddressIdentity(networkId, right);
}
