// Parsed as a module to feature-detect modern syntax without eval or inline scripts.
const modernSyntaxSupported = ({ value: 1 })?.value ?? 0;
if (modernSyntaxSupported !== 1) throw new Error('Modern syntax feature probe failed');
