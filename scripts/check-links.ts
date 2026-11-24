// Checks what Jot reads from a web address, without looking it up:  npm run check:links
import { linkInfo, splitLinks } from '../src/links';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};
const pick = (u: string) => {
  const l = linkInfo(u)!;
  return { site: l.site, chip: l.chip ?? null, name: l.name };
};

eq('GitHub pull request', pick('https://github.com/acme/jot/pull/42'), { site: 'GitHub', chip: { name: 'acme/jot', detail: '#42' }, name: 'acme/jot #42' });
eq('GitHub repo', pick('https://github.com/acme/jot').chip, { name: 'acme/jot' });
eq('Figma file name from the address', pick('https://www.figma.com/design/k3Jd8/Onboarding-v2?node-id=12-4').chip, { name: 'Onboarding v2' });
eq('Linear issue with its title', pick('https://linear.app/acme/issue/PLT-318/api-rate-limits').chip, { name: 'PLT-318', detail: 'Api rate limits' });
eq('Jira key', pick('https://acme.atlassian.net/browse/OPS-12').chip, { name: 'OPS-12' });
eq('Google Doc', pick('https://docs.google.com/document/d/1xYz/edit').chip, { name: 'Google Doc' });
eq('Notion page drops its id', pick('https://www.notion.so/acme/Q4-priorities-0123456789abcdef0123456789abcdef').chip, { name: 'Q4 priorities' });
eq('an article gets its slug as a name', pick('https://www.smashingmagazine.com/2024/03/designing-better-tooltips/'), { site: 'smashingmagazine.com', chip: null, name: 'Designing better tooltips' });
eq('no words: the short address', pick('https://example.com/a/123').name, 'example.com/a/123');
eq('long paths are cut', linkInfo('https://example.com/a/very/long/path/that/goes/on/and/on')!.path, '/a/very/long/path/that/…');
eq('Spotify album (its name would need a lookup)', pick('https://open.spotify.com/album/1V8Qu6CwkBfYucnC').chip, { name: 'Spotify album' });
eq('a home page has no chip', pick('https://www.bbc.co.uk/').chip, null);
eq('Jira issue on a board', pick('https://acme.atlassian.net/jira/software/projects/OPS/boards/7?selectedIssue=OPS-44').chip, { name: 'OPS-44' });
eq('Jira issue, new style', pick('https://acme.atlassian.net/jira/software/c/projects/OPS/issues/OPS-45').chip, { name: 'OPS-45' });
eq('Jira board', pick('https://acme.atlassian.net/jira/software/projects/OPS/boards/7'), { site: 'Jira', chip: { name: 'OPS', detail: 'board' }, name: 'OPS' });
eq('Confluence page with its title', pick('https://acme.atlassian.net/wiki/spaces/ENG/pages/123456/Incident+review+process'), { site: 'Confluence', chip: { name: 'Incident review process', detail: 'ENG' }, name: 'Incident review process' });
eq('Confluence space', pick('https://acme.atlassian.net/wiki/spaces/ENG/overview').chip, { name: 'ENG space' });
eq('Miro board (its name would need a lookup)', pick('https://miro.com/app/board/uXjVN1a2b3c=/'), { site: 'Miro', chip: { name: 'Miro board' }, name: 'Miro board' });
eq('Trello card', pick('https://trello.com/c/AbC123/14-plan-the-offsite').chip, { name: 'Plan the offsite', detail: 'card' });
eq('Bitbucket pull request', pick('https://bitbucket.org/acme/api/pull-requests/9').chip, { name: 'acme/api', detail: '#9' });
eq('not a web address', linkInfo('ftp://x.org/a'), null);
eq('splits a to-do title', splitLinks('Review https://github.com/a/b/pull/1. before standup'), ['Review ', { url: 'https://github.com/a/b/pull/1' }, '. before standup']);
eq('markdown links keep their words', splitLinks('Read [the doc](https://x.com/d) today'), ['Read ', { url: 'https://x.com/d', text: 'the doc' }, ' today']);
eq('a #fragment is part of the address', splitLinks('See https://x.com/a#b')[1], { url: 'https://x.com/a#b' });

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
