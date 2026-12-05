/**
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const colors = {
  light: {
    text: '#1f2e31',
    tint: '#367069',
    background: '#f6f9f8',
    foreground: '#1f2e31',
    card: '#fcfdfd',
    cardForeground: '#1b2e32',
    primary: '#367069',
    primaryForeground: '#f8fbfa',
    secondary: '#dfeae1',
    secondaryForeground: '#195751',
    muted: '#e7efec',
    mutedForeground: '#5c6e70',
    accent: '#f1e5d0',
    accentForeground: '#5c3d23',
    destructive: '#ad2e3b',
    destructiveForeground: '#ffffff',
    border: '#dde5e2',
    input: '#bdd0c9',
    cardBorder: '#d5e2dd',
  },
  dark: {
    text: '#eaf1ee',
    tint: '#38bc9e',
    background: '#111c1d',
    foreground: '#eaf1ee',
    card: '#172426',
    cardForeground: '#eaf1ee',
    primary: '#38bc9e',
    primaryForeground: '#111c1d',
    secondary: '#243738',
    secondaryForeground: '#eaf1ee',
    muted: '#203132',
    mutedForeground: '#a0b6b0',
    accent: '#4f3d26',
    accentForeground: '#efe1c8',
    destructive: '#c13342',
    destructiveForeground: '#ffffff',
    border: '#304546',
    input: '#3f595a',
    cardBorder: '#304546',
  },

  radius: 12,
};

export default colors;
