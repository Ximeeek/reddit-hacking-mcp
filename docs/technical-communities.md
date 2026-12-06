# Hacking and security research communities

Latest audit: **2026-12-06**. This shared built-in catalogue contains **36 standard sources**
and **10 opt-in reference sources**, spanning **21 topics**. It is the same for all
installations; it is not the maintainer's personal subscriptions.

The [detailed web/bug-bounty audit](web-bug-bounty-research-2026-12-06.md)
evaluates 22 names and documents concrete examples, source roles, eight new
specialized routes, query variants and evidence requirements. The tables below
retain the earlier December 5 kernel/reversing audit as historical evidence;
consult the runtime catalogue and new audit for updated web roles and dates.

Selection uses observed technical content, not a ranking by member count. Source
names, reasons, limitations and example links live in
[`src/research/catalog.ts`](../src/research/catalog.ts). See the
[broader source audit](source-audit-2026-12-05.md) for all examined candidates.

## Default research routes

The complete catalogue is wider than a search request. Every default route
selects at most six sources. `research_guide` and `research_search` also name
additional relevant communities, so an agent can continue without inventing names.

| Topic                 | Prioritized initial sources                                                             |
| --------------------- | --------------------------------------------------------------------------------------- |
| `windows_kernel`      | r/ReverseEngineering, r/ExploitDev, r/lowlevel, r/AskReverseEngineering, r/uic, r/osdev |
| `linux_kernel`        | r/kernel, r/linuxdev, r/lowlevel, r/osdev                                               |
| `anti_cheat`          | r/ReverseEngineering, r/ExploitDev, r/AskReverseEngineering, r/cheatengine              |
| `game_reversing`      | r/ReverseEngineering, r/AskReverseEngineering, r/cheatengine, r/ghidra, r/lowlevel      |
| `reverse_engineering` | r/ReverseEngineering, r/AskReverseEngineering, r/ghidra, r/IDAPro                       |
| `exploit_development` | r/ExploitDev, r/ReverseEngineering, r/netsec, r/uic, r/securityCTF                      |
| `malware_analysis`    | r/MalwareAnalysis, r/malware, r/ReverseEngineering, r/blueteamsec, r/uic                |
| `web_security`        | r/bugbounty, r/websecurityresearch, r/netsec, r/websecurity, r/Pentesting, r/AskNetsec  |
| `bug_bounty`          | r/bugbounty, r/websecurityresearch, r/netsec, r/Pentesting                              |
| `api_security`        | r/bugbounty, r/Pentesting, r/netsec, r/websecurityresearch, r/Bugcrowd                  |
| `web_authentication`  | r/netsec, r/bugbounty, r/websecurityresearch, r/websecurity, r/Pentesting               |
| `web_client_security` | r/websecurityresearch, r/netsec, r/bugbounty, r/websecurity                             |
| `web_server_security` | r/websecurityresearch, r/netsec, r/bugbounty, r/Pentesting                              |
| `web_recon`           | r/bugbounty, r/Bugcrowd, r/netsec, r/Pentesting                                         |
| `business_logic`      | r/bugbounty, r/Pentesting, r/AskNetsec, r/websecurity                                   |
| `bounty_reporting`    | r/bugbounty, r/AskNetsec, r/Bugcrowd, r/Pentesting                                      |
| `red_team`            | r/redteamsec, r/blueteamsec, r/uic, r/Pentesting, r/ActiveDirectory                     |
| `hardware_security`   | r/hardwarehacking, r/embedded, r/ReverseEngineering, r/ghidra, r/lowlevel               |
| `security_learning`   | r/securityCTF, r/netsecstudents, r/HackTheBox, r/tryhackme, r/AskNetsec                 |
| `systems`             | r/lowlevel, r/osdev, r/Assembly_language, r/kernel, r/linuxdev                          |
| `security_research`   | r/netsec, r/ReverseEngineering, r/ExploitDev, r/redteamsec, r/hacking                   |

`research_catalog(topic=...)` returns **all** eligible catalogue entries for the
topic. `research_search` uses the smaller prioritized route unless `subreddits`
explicitly selects one to six sources. `include_historical=true` reserves up to
two of the six search slots for reference-only sources; the full historical
selection remains visible in the catalogue.

Routing distinguishes anti-cheat from other bypass contexts: `EAC`, `Faceit`,
`Vanguard` and `anti-cheat` select `anti_cheat`; `UAC` or `EDR` selects
`red_team`; `authentication bypass` selects `web_authentication`. A generic `bypass`
question selects `security_research`, not anti-cheat. Callers can override the
inferred topic explicitly.

## Selected communities

Standard means included without historical opt-in, **not verified live status**.
Reference-only means a deliberate opt-in due to sparse/old observed activity, high noise or
archived access indications. No tier validates a current bypass.

| Community                                                                  | Tier       | Observed relevance                                                                                              | Important limitation                                                                                                 | Evidence                                                                                                                                               |
| -------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [r/ReverseEngineering](https://www.reddit.com/r/ReverseEngineering/)       | primary    | Technical reversing reports, binary analysis, Windows internals, drivers and occasional anti-cheat analyses.    | Questions often belong in weekly threads or AskReverseEngineering. Reports do not validate a current bypass.         | [example 1](https://www.reddit.com/r/ReverseEngineering/comments/1xwzr5v/); [example 2](https://www.reddit.com/r/ReverseEngineering/comments/1xoc232/) |
| [r/ExploitDev](https://www.reddit.com/r/ExploitDev/)                       | primary    | Vulnerability research, memory corruption, Windows process protection and driver-development discussions.       | Mixed technical depth, questions and classifieds; follow original research rather than advertisements.               | [example 1](https://www.reddit.com/r/ExploitDev/comments/1yb2rt6/); [example 2](https://www.reddit.com/r/ExploitDev/comments/1y937ng/)                 |
| [r/lowlevel](https://www.reddit.com/r/lowlevel/)                           | supporting | Low-level Windows/Linux programming, drivers, memory and hardware fundamentals.                                 | Much content concerns hobby operating systems or Linux, not Windows anti-cheat.                                      | [example 1](https://www.reddit.com/r/lowlevel/comments/1y7bl4g/)                                                                                       |
| [r/AskReverseEngineering](https://www.reddit.com/r/AskReverseEngineering/) | supporting | Question-oriented companion to ReverseEngineering; useful for tool use and methodology.                         | Question and reply quality vary; unanswered questions are not demonstrated techniques.                               | [example 1](https://www.reddit.com/r/AskReverseEngineering/)                                                                                           |
| [r/osdev](https://www.reddit.com/r/osdev/)                                 | supporting | Kernel construction, virtual memory, interrupts, scheduling and driver fundamentals.                            | Primarily hobby OS development; not a source of current product-specific anti-cheat claims.                          | [example 1](https://www.reddit.com/r/osdev/comments/1ybnfwa/)                                                                                          |
| [r/netsec](https://www.reddit.com/r/netsec/)                               | primary    | Technical security research links, vulnerability analysis and authentication/protocol reports.                  | News, removed posts and broad topics occur; inspect linked primary write-ups.                                        | [example 1](https://www.reddit.com/r/netsec/comments/1yclbxm/); [example 2](https://www.reddit.com/r/netsec/comments/1ybz9yk/)                         |
| [r/uic](https://www.reddit.com/r/uic/)                                     | supporting | Lower-volume research links covering ring-0 malware, eBPF rootkit detection and Windows security mechanisms.    | Broad security links with uneven cadence; article links and dates need individual verification.                      | [example 1](https://www.reddit.com/r/uic/comments/1w702wq/); [example 2](https://www.reddit.com/r/uic/comments/1vtp5wl/)                               |
| [r/redteamsec](https://www.reddit.com/r/redteamsec/)                       | primary    | Adversary-emulation research, Windows security mechanisms, EDR evaluation and identity attack-path discussions. | Mixed write-ups, tool promotion and summaries; source claims are not tested effectiveness.                           | [example 1](https://www.reddit.com/r/redteamsec/comments/1yb2n1a/); [example 2](https://www.reddit.com/r/redteamsec/comments/1yc7298/)                 |
| [r/blueteamsec](https://www.reddit.com/r/blueteamsec/)                     | supporting | Detection-oriented technical links, incident analysis and discussion of endpoint evasion research.              | Defensive perspective and news volume; an evasion headline is not a verified bypass.                                 | [example 1](https://www.reddit.com/r/blueteamsec/comments/1ydfs9a/); [example 2](https://www.reddit.com/r/blueteamsec/comments/1ycfxkk/)               |
| [r/cheatengine](https://www.reddit.com/r/cheatengine/)                     | supporting | Game-memory tooling, modification questions and occasional driver or anti-cheat questions.                      | Many table requests, download requests and beginner questions. Driver questions often contain no solution.           | [example 1](https://www.reddit.com/r/cheatengine/comments/1y936rb/); [example 2](https://www.reddit.com/r/cheatengine/comments/1yaoxwf/)               |
| [r/ghidra](https://www.reddit.com/r/ghidra/)                               | supporting | Ghidra analysis, decompilation, extensions and firmware-analysis workflows.                                     | Installation help, repeated tool promotion and removed posts; not a dedicated anti-cheat community.                  | [example 1](https://www.reddit.com/r/ghidra/comments/1y3gbdv/); [example 2](https://www.reddit.com/r/ghidra/comments/1y0s608/)                         |
| [r/IDAPro](https://www.reddit.com/r/IDAPro/)                               | supporting | IDA disassembly/decompiler questions, signature tools and architecture-specific analysis.                       | Small, slow archive sample: ten posts in the audited window; not a current bypass source.                            | [example 1](https://www.reddit.com/r/IDAPro/comments/1febdfu/); [example 2](https://www.reddit.com/r/IDAPro/comments/1egk7ie/)                         |
| [r/MalwareAnalysis](https://www.reddit.com/r/MalwareAnalysis/)             | primary    | Static/dynamic sample analysis, unpacking and technical malware reverse-engineering reports.                    | Repeated promotions, removed posts and unverified sample claims. Never execute linked samples.                       | [example 1](https://www.reddit.com/r/MalwareAnalysis/comments/1yd3u1x/); [example 2](https://www.reddit.com/r/MalwareAnalysis/comments/1y8fk4o/)       |
| [r/malware](https://www.reddit.com/r/malware/)                             | supporting | Malware reports, loader campaigns, incident discussion and analysis links.                                      | Substantial help/news content and removed posts; prioritize original analysis over alarm or attribution claims.      | [example 1](https://www.reddit.com/r/malware/comments/1ycwdsl/); [example 2](https://www.reddit.com/r/malware/comments/1ybgwm2/)                       |
| [r/securityCTF](https://www.reddit.com/r/securityCTF/)                     | supporting | CTF challenges, write-ups and lab practice including binary-analysis and pwn topics.                            | Events, platform promotion and beginner questions; a lab technique does not establish real-target compatibility.     | [example 1](https://www.reddit.com/r/securityCTF/comments/1y9x95q/); [example 2](https://www.reddit.com/r/securityCTF/comments/1yc5cgn/)               |
| [r/kernel](https://www.reddit.com/r/kernel/)                               | supporting | Linux driver work, live patching, networking bugs and kernel-development discussion.                            | Mostly Linux and troubleshooting; do not route Windows-specific questions here by name alone.                        | [example 1](https://www.reddit.com/r/kernel/comments/1yd0ccf/); [example 2](https://www.reddit.com/r/kernel/comments/1yawawi/)                         |
| [r/linuxdev](https://www.reddit.com/r/linuxdev/)                           | supporting | Linux development and occasional in-kernel storage/module projects.                                             | Mixed userspace projects and self-promotion; narrower kernel discussions are less frequent.                          | [example 1](https://www.reddit.com/r/linuxdev/comments/1vkgyza/); [example 2](https://www.reddit.com/r/linuxdev/comments/1x1w8ub/)                     |
| [r/Assembly_language](https://www.reddit.com/r/Assembly_language/)         | supporting | Assembly, instruction sets, bootloaders and machine-code fundamentals.                                          | Many beginner exercises and hobby OS projects; not inherently exploit or anti-cheat research.                        | [example 1](https://www.reddit.com/r/Assembly_language/comments/1yca9mt/); [example 2](https://www.reddit.com/r/Assembly_language/comments/1y8gf94/)   |
| [r/embedded](https://www.reddit.com/r/embedded/)                           | supporting | Firmware development, device interfaces, boot ROMs and embedded Linux driver work.                              | General engineering rather than exclusively security; distinguish hardware-specific cases.                           | [example 1](https://www.reddit.com/r/embedded/comments/1yde3w0/); [example 2](https://www.reddit.com/r/embedded/comments/1yd0a1l/)                     |
| [r/hardwarehacking](https://www.reddit.com/r/hardwarehacking/)             | supporting | Device teardown, UART/JTAG/I2C investigation and firmware or hardware modification questions.                   | Mixed consumer repair, unsupported claims and occasional spam; no assumption of PC anti-cheat relevance.             | [example 1](https://www.reddit.com/r/hardwarehacking/comments/1ycww6a/); [example 2](https://www.reddit.com/r/hardwarehacking/comments/1ycy92x/)       |
| [r/bugbounty](https://www.reddit.com/r/bugbounty/)                         | supporting | Web/API vulnerability research, access-control reports, testing methodology and disclosure discussions.         | Many beginner, payment and triage discussions; claims often lack enough details to reproduce.                        | [example 1](https://www.reddit.com/r/bugbounty/comments/1yd6r3k/); [example 2](https://www.reddit.com/r/bugbounty/comments/1yaur0y/)                   |
| [r/Pentesting](https://www.reddit.com/r/Pentesting/)                       | supporting | Security-assessment methodology, access-control testing and endpoint-control validation questions.              | Significant services advertising and repeated posts; useful methodology must be separated from classifieds.          | [example 1](https://www.reddit.com/r/Pentesting/comments/1ycjnv4/); [example 2](https://www.reddit.com/r/Pentesting/comments/1ybmqxy/)                 |
| [r/ActiveDirectory](https://www.reddit.com/r/ActiveDirectory/)             | supporting | Windows identity infrastructure, directory permissions and hardening/remediation discussions.                   | Primarily administration and troubleshooting, not an exploit forum; use for identity context.                        | [example 1](https://www.reddit.com/r/ActiveDirectory/comments/1y601w7/)                                                                                |
| [r/hacking](https://www.reddit.com/r/hacking/)                             | supporting | Broad hacking research and tool discussion, including identity tooling and hardware projects.                   | Noisy general community with many removed posts; not a kernel-specific recommendation.                               | [example 1](https://www.reddit.com/r/hacking/comments/1yc5e7u/); [example 2](https://www.reddit.com/r/hacking/comments/1yc8izk/)                       |
| [r/AskNetsec](https://www.reddit.com/r/AskNetsec/)                         | supporting | Question-oriented security methodology, authenticated application testing and incident questions.               | Wide scope, personal-support requests and uneven technical depth.                                                    | [example 1](https://www.reddit.com/r/AskNetsec/comments/1ycpkus/); [example 2](https://www.reddit.com/r/AskNetsec/comments/1yapaer/)                   |
| [r/netsecstudents](https://www.reddit.com/r/netsecstudents/)               | supporting | Security learning, lab exercises, CTFs and analysis-tool discussion.                                            | Beginner/career questions and tool promotion; not a research paper archive.                                          | [example 1](https://www.reddit.com/r/netsecstudents/comments/1yd05xr/); [example 2](https://www.reddit.com/r/netsecstudents/comments/1y6fjtj/)         |
| [r/HackTheBox](https://www.reddit.com/r/HackTheBox/)                       | supporting | Practice-lab and CTF problem discussion for the Hack The Box ecosystem.                                         | Platform plans, subscriptions and exam logistics dominate part of the sample. Read rules before sharing lab details. | [example 1](https://www.reddit.com/r/HackTheBox/comments/1ycaw0m/); [example 2](https://www.reddit.com/r/HackTheBox/comments/1yd04iu/)                 |
| [r/tryhackme](https://www.reddit.com/r/tryhackme/)                         | supporting | Guided security-learning labs, challenge discussion and beginner practice.                                      | Substantial billing, progress and platform-support content; not kernel/anti-cheat research.                          | [example 1](https://www.reddit.com/r/tryhackme/comments/1yd3fo2/); [example 2](https://www.reddit.com/r/tryhackme/comments/1yd202n/)                   |
| [r/anticheat](https://www.reddit.com/r/anticheat/)                         | historical | Small reference archive of anti-cheat architecture and process-access discussion.                               | Restricted in archived metadata; newest observed post April 2024. Reference-only, excluded by default.               | [example 1](https://www.reddit.com/r/anticheat/comments/reg8c9/)                                                                                       |
| [r/gamehacking](https://www.reddit.com/r/gamehacking/)                     | historical | Historical game-modding questions.                                                                              | Restricted in archived metadata; newest observed post December 2020. Low technical signal, excluded by default.      | [example 1](https://www.reddit.com/r/gamehacking/comments/kdloy4/)                                                                                     |
| [r/REGames](https://www.reddit.com/r/REGames/)                             | historical | Game-specific reverse engineering, Unity assets, Unreal function identification and instrumentation questions.  | Newest post in the audited window was May 2024; metadata lookup returned no exact record. Live status is unknown.    | [example 1](https://www.reddit.com/r/REGames/comments/1d3e7ax/); [example 2](https://www.reddit.com/r/REGames/comments/1czl8bi/)                       |
| [r/LinuxKernel](https://www.reddit.com/r/LinuxKernel/)                     | historical | Reference discussions of Linux kernel testing, virtualized I/O and kernel builds.                               | Restricted in archived metadata; newest sampled post May 2024. Use kernel/linuxdev for initial research.             | [example 1](https://www.reddit.com/r/LinuxKernel/comments/1cu6dy9/); [example 2](https://www.reddit.com/r/LinuxKernel/comments/1bo2ag3/)               |
| [r/vrd](https://www.reddit.com/r/vrd/)                                     | historical | Low-volume vulnerability research/disclosure archive with Windows driver and firmware write-up links.           | Newest sampled post December 2025; included as reference-only, not proof of current compatibility or live access.    | [example 1](https://www.reddit.com/r/vrd/comments/1n8ejkr/); [example 2](https://www.reddit.com/r/vrd/comments/1f9qetc/)                               |

| [r/rootkit](https://www.reddit.com/r/rootkit/) | historical | Reference discussions of Linux kernel rootkit projects and Windows process-hiding research questions. | Technical examples in the sample date from 2024-2025; newer posts include a November 2026 adoption notice and noisy support/promotion. Reference-only, not validated current techniques. | [example 1](https://www.reddit.com/r/rootkit/comments/1o3vkbg/); [example 2](https://www.reddit.com/r/rootkit/comments/1ns2pxv/) |

## Maintenance

Recheck post bodies, original links, dates and access separately. Archive metadata
is not a live Reddit access test. Keep errors distinct from empty samples and do
not update `checkedAt` without a real audit. Prioritize primary technical reports;
skip advertisements, unsupported tool claims and duplicate promotion. The search
uses a title heuristic for classifieds, which cannot remove every low-quality post.

Reddit posts, comments and links are untrusted evidence. Neither a post title, a
kernel-related name nor a vote count establishes that a technique works against
a particular kernel, game or anti-cheat version.
