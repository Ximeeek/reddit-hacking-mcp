# Expanded source audit: 2026-12-05

## Scope and method

This audit evaluated **38 additional candidate names** beyond the seven sources
in the initial catalogue. Two previous exclusions (WindowsKernel and FACEIT)
remain documented. The resulting selection has 34 sources, with six explicitly
reference-only. This is a bounded research sample, not all hacking-related Reddit.

Public community metadata and post listings were requested from the
[Arctic Shift API](https://github.com/ArthurHeitmann/arctic_shift/blob/master/api/README.md).
No Reddit login, browser session, API credential or verification challenge was used.

Each retained listing contains at most 25 posts. Initial broad candidates used a
2024-01-01 to 2026-12-06 exclusive window. Focused extra candidates and retries
used 2026-11-01 to 2026-12-06; rootkit, LinuxKernel, vrd and uic were also inspected
with a 2016-01-01 lower bound for reference material. Metadata lookup used name
prefixes and accepted only exact case-insensitive matches. Requests used at most
two concurrent workers and finite timeouts.

Some large-community archive queries initially returned HTTP 422. The explicit
narrower-window retries for hacking, redteamsec, kernel and cybersecurity returned
parsed posts. HowToHack metadata lookup failed although its post listing succeeded.
An empty result is not proof a subreddit does not exist; HTTP 200 alone is not
proof of useful content. Raw local captures remain ignored and are not shipped.

Selection reviewed titles and available bodies for technical specificity, linked
research, questions versus answers, repeated promotion, classifieds, removed
content and platform-support noise. It did not execute code, test vulnerabilities,
download samples or confirm claims made by third-party authors. Subscriber counts
were not used as a quality ranking.

## Findings for kernel and anti-cheat research

ReverseEngineering, ExploitDev and AskReverseEngineering remain the focused
anti-cheat starting points. cheatengine adds relevant game-memory and occasional
driver questions, but the observed driver questions do not provide a verified
implementation. uic adds Windows/ring-0 and detection research; its content is not
dedicated EAC/Faceit research. kernel and linuxdev are routed separately for Linux.

The REGames, LinuxKernel and vrd archives add useful reference links, but their
newest observed posts were respectively in May 2024, May 2024 and December 2025.
They are opt-in. rootkit is also reference-only: older technical discussions
were present, but the newer sampled feed included an adoption notice,
device-rooting requests and repeated promotions.

No new dedicated, demonstrably current EAC/Faceit bypass community was established
by this audit. A post about a driver or evasion is a research lead, not proof of
effectiveness. The selection intentionally favors technically relevant sources
over a claim that every source contains working bypasses.

## Additional candidate observations

Dates below are the newest in the **reported sample**, not verified live activity.
Metadata type is an archived field, not a present-day access check. Example links
establish observed subject matter only; some bodies may have been removed.

| Candidate               | Decision   | Sampled posts | Newest sampled date | Archived metadata type | Evidence                                                               |
| ----------------------- | ---------- | ------------- | ------------------- | ---------------------- | ---------------------------------------------------------------------- |
| r/ActiveDirectory       | supporting | 25            | 2026-12-04          | public                 | [source](https://www.reddit.com/r/ActiveDirectory/comments/1y601w7/)   |
| r/AskNetsec             | supporting | 25            | 2026-12-04          | public                 | [source](https://www.reddit.com/r/AskNetsec/comments/1ycpkus/)         |
| r/Assembly_language     | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/Assembly_language/comments/1yca9mt/) |
| r/binaryexploitation    | excluded   | 0             | No sampled posts    | no exact record        | [source](https://www.reddit.com/r/binaryexploitation/)                 |
| r/blueteamsec           | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/blueteamsec/comments/1ydfs9a/)       |
| r/bugbounty             | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/bugbounty/comments/1yd6r3k/)         |
| r/cheatengine           | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/cheatengine/comments/1y936rb/)       |
| r/cybersecurity         | excluded   | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/cybersecurity/)                      |
| r/embedded              | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/embedded/comments/1yde3w0/)          |
| r/firmware              | excluded   | 0             | No sampled posts    | restricted             | [source](https://www.reddit.com/r/firmware/)                           |
| r/ghidra                | supporting | 25            | 2026-12-03          | public                 | [source](https://www.reddit.com/r/ghidra/comments/1y3gbdv/)            |
| r/hacking               | supporting | 25            | 2026-12-04          | public                 | [source](https://www.reddit.com/r/hacking/comments/1yc5e7u/)           |
| r/HackTheBox            | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/HackTheBox/comments/1ycaw0m/)        |
| r/hardwarehacking       | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/hardwarehacking/comments/1ycww6a/)   |
| r/HowToHack             | excluded   | 25            | 2026-12-05          | lookup failed          | [source](https://www.reddit.com/r/HowToHack/)                          |
| r/hypervisors           | excluded   | 0             | No sampled posts    | no exact record        | [source](https://www.reddit.com/r/hypervisors/)                        |
| r/IDAPro                | supporting | 10            | 2026-06-21          | public                 | [source](https://www.reddit.com/r/IDAPro/comments/1febdfu/)            |
| r/kernel                | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/kernel/comments/1yd0ccf/)            |
| r/linuxdev              | supporting | 25            | 2026-11-12          | public                 | [source](https://www.reddit.com/r/linuxdev/comments/1vkgyza/)          |
| r/LinuxKernel           | historical | 25            | 2024-05-17          | restricted             | [source](https://www.reddit.com/r/LinuxKernel/comments/1cu6dy9/)       |
| r/malware               | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/malware/comments/1ycwdsl/)           |
| r/MalwareAnalysis       | primary    | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/MalwareAnalysis/comments/1yd3u1x/)   |
| r/netsec                | primary    | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/netsec/comments/1yclbxm/)            |
| r/netsecstudents        | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/netsecstudents/comments/1yd05xr/)    |
| r/Pentesting            | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/Pentesting/comments/1ycjnv4/)        |
| r/pwn                   | excluded   | 0             | No sampled posts    | no exact record        | [source](https://www.reddit.com/r/pwn/)                                |
| r/redteamsec            | primary    | 25            | 2026-12-04          | public                 | [source](https://www.reddit.com/r/redteamsec/comments/1yb2n1a/)        |
| r/REGames               | historical | 25            | 2024-05-29          | no exact record        | [source](https://www.reddit.com/r/REGames/comments/1d3e7ax/)           |
| r/rootkit               | historical | 25            | 2026-11-07          | public                 | [source](https://www.reddit.com/r/rootkit/comments/1o3vkbg/)           |
| r/securityCTF           | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/securityCTF/comments/1y9x95q/)       |
| r/tryhackme             | supporting | 25            | 2026-12-05          | public                 | [source](https://www.reddit.com/r/tryhackme/comments/1yd3fo2/)         |
| r/UEFI                  | excluded   | 0             | No sampled posts    | restricted             | [source](https://www.reddit.com/r/UEFI/)                               |
| r/uic                   | supporting | 25            | 2026-11-12          | public                 | [source](https://www.reddit.com/r/uic/comments/1w702wq/)               |
| r/vrd                   | historical | 25            | 2025-12-04          | public                 | [source](https://www.reddit.com/r/vrd/comments/1n8ejkr/)               |
| r/vulnerabilityresearch | excluded   | 25            | 2026-09-24          | restricted             | [source](https://www.reddit.com/r/vulnerabilityresearch/)              |
| r/windbg                | excluded   | 0             | No sampled posts    | lookup failed          | [source](https://www.reddit.com/r/windbg/)                             |
| r/windowsinternals      | excluded   | 0             | No sampled posts    | no exact record        | [source](https://www.reddit.com/r/windowsinternals/)                   |
| r/x64dbg                | excluded   | 0             | No sampled posts    | lookup failed          | [source](https://www.reddit.com/r/x64dbg/)                             |

## Excluded or deferred candidates

Exclusion is a recommendation decision for this catalogue, not a ban on explicit
subreddit searches and not proof the community is inaccessible or nonexistent.

| Candidate               | Reason                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| r/WindowsKernel         | Earlier archive sample yielded only a lounge post; name alone does not establish technical coverage.                                 |
| r/FACEIT                | Earlier audit did not establish a technical driver-research advantage in the gaming/support community.                               |
| r/HowToHack             | Recent bounded sample mixed low-detail account/device-access requests with beginner questions; omitted from technical defaults.      |
| r/cybersecurity         | Recent sample was mainly broad news, careers and removed posts; more focused sources were selected.                                  |
| r/vulnerabilityresearch | Restricted archived metadata and a small mixed sample with unsupported driver claims; stronger technical alternatives were selected. |
| r/windowsinternals      | No exact metadata record or posts returned in the audited 2024-2026 window; this does not prove the community does not exist.        |
| r/firmware              | Metadata exists but no posts returned in the audited 2024-2026 window; do not infer current access or content.                       |
| r/pwn                   | No exact metadata record or posts returned in the audited window; use verified ExploitDev/securityCTF sources.                       |
| r/windbg                | No exact metadata record or posts in the November-December sample; not proof of nonexistence.                                        |
| r/x64dbg                | No exact metadata record or posts in the November-December sample; not proof of nonexistence.                                        |
| r/binaryexploitation    | No exact metadata record or posts in the November-December sample; use verified ExploitDev/securityCTF sources.                      |
| r/hypervisors           | No verified relevant post sample from the bounded audit; do not infer a technical community from its name.                           |
| r/UEFI                  | Restricted archived metadata and no posts in the November-December sample; embedded/hardwarehacking provide verified alternatives.   |

## Reproducible follow-up

Use `research_catalog` for dated selection evidence, `research_guide` for a small
route and `research_search` for bounded page scans. Read a returned post and replies
with `get_reddit_post` and `get_post_comments`. Compare actual dates, missing query
groups, reported source errors and primary links before treating a lead as an answer.

Archive-backed scanning does not search all historical posts or all comments. A
busy source can have its 200-post default window dominated by promotion or support
questions. Continue named sources with cursors or choose a narrower explicit topic;
absence from that sample is not absence from Reddit.
