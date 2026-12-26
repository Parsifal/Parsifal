import { writeFile } from 'node:fs/promises';

const query = `
  query($login: String!, $after: String) {
    user(login: $login) {
      contributionsCollection { contributionCalendar { totalContributions } }
      repositories(first: 100, after: $after, privacy: PUBLIC, isFork: false, ownerAffiliations: [OWNER]) {
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          stargazerCount
          languages(first: 100, orderBy: {field: SIZE, direction: DESC}) {
            edges { size node { name } }
          }
        }
      }
    }
  }`;

const login = process.env.GITHUB_REPOSITORY_OWNER || 'Parsifal';
const repos = [];
let after, contributions;
do {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login, after } }),
  });
  if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(errors.map(error => error.message).join('\n'));
  const { contributionsCollection, repositories } = data.user;
  contributions = contributionsCollection.contributionCalendar.totalContributions;
  repos.push(...repositories.nodes);
  after = repositories.pageInfo.hasNextPage ? repositories.pageInfo.endCursor : null;
} while (after);

const stars = repos.reduce((sum, repo) => sum + repo.stargazerCount, 0);
const bytes = new Map();
for (const repo of repos) {
  if (repo.name === login) continue; // Exclude this profile's own automation.
  for (const { node, size } of repo.languages.edges) {
    bytes.set(node.name, (bytes.get(node.name) || 0) + size);
  }
}
const languages = [...bytes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const sumBytes = entries => entries.reduce((sum, [, size]) => sum + size, 0);
const total = sumBytes(languages);
if (languages.length > 4) languages.push(['Other', sumBytes(languages.splice(3))]);

const colors = ['#54e2cd', '#ff8c92', '#ffd082', '#bba2ff'];
const metrics = [
  [contributions, 'Contributions · 1y'],
  [repos.length, 'Public repos'],
  [stars, 'Stars earned'],
];
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

async function render(mobile) {
  const width = mobile ? 360 : 680;
  const height = mobile ? 156 : 166;
  const margin = mobile ? 12 : 20;
  const inner = width - margin * 2;
  const columns = Math.min(languages.length, mobile ? 2 : 4);
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    '  <title>GitHub activity and language shares by code size across original public projects</title>',
    `  <rect width="${width}" height="${height}" rx="12" fill="#191c39"/>`,
    '  <g font-family="Arial, sans-serif" text-anchor="middle" fill="#f3f4ff">',
  ];
  metrics.forEach(([value, label], i) => {
    const x = (i + 0.5) * width / 3;
    svg.push(
      `    <text x="${x}" y="${mobile ? 34 : 46}" font-size="${mobile ? 26 : 34}" font-weight="bold" fill="${colors[i]}">${value}</text>`,
      `    <text x="${x}" y="${mobile ? 56 : 74}" font-size="${mobile ? 13 : 19}">${label}</text>`,
    );
  });
  let offset = 0;
  languages.forEach(([name, size], i) => {
    const share = size / total;
    const x = margin + (i % columns + 0.5) * inner / columns;
    const y = mobile ? 108 + Math.floor(i / columns) * 27 : 141;
    const start = Math.round(offset * inner);
    offset += share;
    const segment = Math.round(offset * inner) - start;
    const label = `${escape(name)} ${(share * 100).toFixed(1)}%`;
    const fit = label.length > 16 ? ' textLength="146" lengthAdjust="spacingAndGlyphs"' : '';
    svg.push(
      `    <rect x="${margin + start}" y="${mobile ? 74 : 100}" width="${segment}" height="10" fill="${colors[i]}"/>`,
      `    <text x="${x}" y="${y}" font-size="${mobile ? 15 : 18}" fill="${colors[i]}"${fit}>${label}</text>`,
    );
  });
  svg.push('  </g>', '</svg>', '');
  await writeFile(mobile ? 'assets/github-mobile.svg' : 'assets/github.svg', svg.join('\n'));
}

await render(false);
await render(true);
