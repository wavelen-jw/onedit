# 온편집 Host SDK 2.0.17

This workspace contains the TypeScript client entry and implementation, versioned request/response schemas, contract tests and a loopback sample. The release SDK archive is a separate installable package. This workspace does not contain the editor or its Core binaries.

From the application source root, install the locked dependencies with `npm ci --ignore-scripts --no-audit --no-fund`. Run `npm --prefix sdk run build`, then `npm --prefix sdk test`. The browser sample requires the same release's verified runtime; see [Quickstart](QUICKSTART.md). Contract tests run from this source workspace or the unpacked SDK archive.

The client is `OneditHostClient`; wire protocol `onedit-host`, transport 2, API 1.0, application contract `onedit-ai/1.0`. The [API reference](API_REFERENCE.md) lists 20 base methods, three optional methods and eight events. [LICENSE](LICENSE) and [NOTICE](NOTICE) govern the first-party SDK files.

[Fit a public report on one page](API_REFERENCE.md#한-쪽-맞춤으로-공공보고서-생성하기) · [Connect an external host](EXTERNAL-HOST.md)

## 라이선스

온편집 Host SDK에는 [Onedit Source Available License 1.0](LICENSE)을 적용합니다. 중앙행정기관·지방자치단체·지정 공공기관은 공공업무에 영구 무상으로 사용할 수 있습니다. 민간기업은 해당 기관의 위탁 범위를 벗어나 자체 업무나 제품에 사용하려면 사전 서면 허락을 받아야 합니다. [고지](NOTICE)
