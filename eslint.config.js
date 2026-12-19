// @ts-check
import tseslint from 'typescript-eslint';

const PRESENTATION_DIRS = ['render', 'audio', 'app', 'input', 'dialogue'];

/** Import bans for code that must run headless in Node (sim, core, content). */
const pureImportBan = {
  patterns: [
    { group: ['three', 'three/*', 'postprocessing'], message: 'Pure code must not import rendering libraries.' },
    ...PRESENTATION_DIRS.map((dir) => ({
      group: [`**/${dir}/*`, `**/${dir}`],
      message: `Pure code must not import from src/${dir}/.`,
    })),
  ],
};

const pureGlobalBans = [
  { object: 'Math', property: 'random', message: 'Use the seeded RNG (core/rng.ts).' },
  { object: 'Date', property: 'now', message: 'Time comes from the sim clock or the loop dt.' },
  { object: 'performance', property: 'now', message: 'Time comes from the sim clock or the loop dt.' },
];

/** HTML injection: mod content goes into the DOM via textContent only. */
const htmlSinkBans = [
  {
    selector: "AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]",
    message: 'Use textContent / DOM nodes; content strings can come from third-party mods.',
  },
  {
    selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
    message: 'Use textContent / DOM nodes; content strings can come from third-party mods.',
  },
];

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'public/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-restricted-syntax': ['error', ...htmlSinkBans],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/sim/**/*.ts', 'src/core/**/*.ts', 'src/content/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', pureImportBan],
      'no-restricted-properties': ['error', ...pureGlobalBans],
      'no-restricted-globals': ['error', 'window', 'document', 'requestAnimationFrame', 'localStorage', 'navigator'],
      'no-restricted-syntax': [
        'error',
        ...htmlSinkBans,
        { selector: "NewExpression[callee.name='Date']", message: 'Time comes from the sim clock or the loop dt.' },
      ],
    },
  },
  {
    // Audio rule (CLAUDE.md): smooth with setTargetAtTime, never set AudioParam .value per frame.
    // Initial values are set only through audio/params.ts (allowlisted below).
    files: ['src/audio/**/*.ts'],
    ignores: ['src/audio/params.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...htmlSinkBans,
        {
          selector: "AssignmentExpression > MemberExpression.left[property.name='value']",
          message: 'Do not assign AudioParam.value; use setTargetAtTime (or initParam in audio/params.ts).',
        },
      ],
    },
  },
);
