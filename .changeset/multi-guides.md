---
'@readme/cli': minor
---

Support projects with multiple guides. Sections declared in `_readme.yaml`, including those inside a navigation `group`, are linted like the built-in section of their kind, and `oas:sync` and `oas:validate` cover every declared reference section. `lint` also checks `_readme.yaml` itself, and `lint --fix` repairs what it safely can.
