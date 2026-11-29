const regions = new Intl.DisplayNames(["en"], { type: "region" });
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const countryOptions = alphabet
  .split("")
  .flatMap((first) => alphabet.split("").map((second) => `${first}${second}`))
  .map((code) => ({ code, name: regions.of(code) ?? code }))
  .filter(({ code, name }) => name !== code && !/^unknown\b/i.test(name) && !["EU", "EZ", "UN", "XA", "XB"].includes(code))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));
