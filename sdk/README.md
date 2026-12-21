# 온편집 Host SDK 2.0.0

This workspace contains the TypeScript client entry and implementation, versioned request/response schemas, contract tests and a loopback sample. The release SDK archive is a separate installable package. This workspace does not contain the editor or its Core binaries.

From the application source root, install the locked dependencies with `npm ci --ignore-scripts --no-audit --no-fund`. Run `npm --prefix sdk run build`, then `npm --prefix sdk test`. The browser sample requires the same release's verified runtime; see [Quickstart](QUICKSTART.md). Contract tests run from this source workspace or the unpacked SDK archive.

The client is `OneditHostClient`; wire protocol `onedit-host`, transport 2, API 1.0, application contract `onedit-ai/1.0`. The [API reference](API_REFERENCE.md) lists 20 base methods, three optional methods and eight events. No old aliases, npm registry publication, hosted authorization, or A04 internal sample are included. [LICENSE](LICENSE) and [NOTICE](NOTICE) govern the first-party SDK files.

[Fit a public report on one page](API_REFERENCE.md#한-쪽-맞춤으로-공공보고서-생성하기) · [Connect an external host](EXTERNAL-HOST.md)

## 라이선스

[Onedit Source Available License 1.0](LICENSE)을 적용합니다. 기존 MIT 적용 코드의 이용권은 유지됩니다. 공공업무 위탁 범위를 벗어나 새 변경분을 민간기업의 제품이나 업무에 사용하려면 사전 서면 허락이 필요합니다. [고지](NOTICE)
