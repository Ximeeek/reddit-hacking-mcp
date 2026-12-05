# Technical community catalogue

Audit date: **2026-12-05**. Evidence came from public Arctic Shift metadata
and bounded post samples. This is an archive audit, not a live Reddit login
or a claim that any technique works on a current product build.

| Community                                                                | Use                | Why it is in the catalogue                                                                  | Limits                                                                                     |
| ------------------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [ReverseEngineering](https://www.reddit.com/r/ReverseEngineering/)       | Primary            | Technical reversing, Windows internals and driver analyses; anti-cheat articles also occur. | Specific questions often belong in weekly threads or AskReverseEngineering.                |
| [ExploitDev](https://www.reddit.com/r/ExploitDev/)                       | Primary            | Driver-development questions, process protection and vulnerability research.                | Mixed quality and classifieds; research search filters obvious advertisements/recruitment. |
| [lowlevel](https://www.reddit.com/r/lowlevel/)                           | Supporting         | Windows/Linux low-level code, hardware, drivers and memory.                                 | Not specifically a Windows anti-cheat forum.                                               |
| [AskReverseEngineering](https://www.reddit.com/r/AskReverseEngineering/) | Supporting         | Question-oriented companion of ReverseEngineering.                                          | Some questions have no useful answer.                                                      |
| [osdev](https://www.reddit.com/r/osdev/)                                 | Supporting         | Kernel construction, paging, interrupts, scheduling and driver fundamentals.                | Mostly OS development rather than EAC/Faceit-specific material.                            |
| [anticheat](https://www.reddit.com/r/anticheat/)                         | Historical, opt-in | A small archive of architecture/process-access discussions.                                 | Restricted in archived metadata; newest observed post: 2024-04-13.                         |
| [gamehacking](https://www.reddit.com/r/gamehacking/)                     | Historical, opt-in | Historical modding questions.                                                               | Restricted in archived metadata; newest observed post: 2020-12-15. Low signal.             |

Examples used to establish technical scope, not endorsements:

- [FortiShield kernel-driver discussion](https://www.reddit.com/r/ReverseEngineering/comments/1xwzr5v/)
- [Historical Valve Anti-Cheat reconstruction](https://www.reddit.com/r/ReverseEngineering/comments/1xoc232/)
- [Windows process-protection discussion](https://www.reddit.com/r/ExploitDev/comments/1yb2rt6/)
- [Driver-development question](https://www.reddit.com/r/ExploitDev/comments/1y937ng/)
- [Driver-programming project](https://www.reddit.com/r/lowlevel/comments/1y7bl4g/)
- [Kernel-building question](https://www.reddit.com/r/osdev/comments/1ybnfwa/)
- [Historical EAC process-access discussion](https://www.reddit.com/r/anticheat/comments/reg8c9/)

## Routes

- `anti_cheat`: ReverseEngineering, ExploitDev, AskReverseEngineering.
- `windows_kernel`: ReverseEngineering, ExploitDev, lowlevel, AskReverseEngineering, osdev.
- `game_reversing`: ReverseEngineering, lowlevel, AskReverseEngineering.
- `systems`: lowlevel, osdev.

The inferred route is only a starting point; a caller can name up to six
communities explicitly. This catalogue deliberately avoids claiming a
specialized, current bypass community that the evidence did not establish.

`WindowsKernel` was excluded because the sampled archive yielded only its
lounge post. `FACEIT` was not treated as technical evidence merely because
its name matches the anti-cheat product. Popular gaming-service communities
and complaints about bans are not automatically driver-research sources.

## Maintaining the selection

Check the actual content, technical relevance, dates and access separately.
Use metadata as an archive observation, not proof of current public access.
Keep historical sources opt-in and update `checkedAt` only after a real
re-audit. A new subscriber count alone does not justify a recommendation.
