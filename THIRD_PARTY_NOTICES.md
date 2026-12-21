# Onedit — third-party notices

The [editor license](LICENSE) and [Host SDK license](sdk/LICENSE) contain Onedit Source Available License 1.0. Previously MIT-licensed material remains available under MIT, with the original notice reproduced in the appendix. The [Core distribution notice](THIRD_PARTY_CORE_NOTICE.md) explains the scope of the binary release and the terms that accompany it. Bundled fonts and other third-party material retain their respective licenses.

| File | Internal family and style | Copyright / terms | SHA256 |
|---|---|---|---|
| NotoSansKR-Regular.woff2 | Noto Sans KR / Regular | Adobe 2014–2021 · SIL OFL 1.1 (RFN Source) | d1bf8649914a4fe9477a8735bf056383e44e466141fb3d61897252e06d900c1a |
| NotoSansKR-Bold.woff2 | Noto Sans KR Thin / Bold | Adobe 2014–2021 · SIL OFL 1.1 (RFN Source) | dab3d492daa687386292cff1499225db580f931f800ee0d124eb0636378c6020 |
| NotoSansKR-ExtraLight.woff2 | Noto Sans KR ExtraLight / Regular | Adobe 2014–2021 · SIL OFL 1.1 (RFN Source) | 3b5cac6af73fd94fa91ded10f6cfc54c7ce52189986fe7ca6fd457208f1d3673 |
| NotoSerifKR-Regular.woff2 | Noto Serif KR ExtraLight / Regular | File: Adobe 2017–2024 · upstream SIL OFL 1.1 | c9a1e3ac69994d680883b53b1fd83d520733b704792522a932bfaa276117de45 |
| NotoSerifKR-Bold.woff2 | Noto Serif KR ExtraLight / Bold | File: Adobe 2017–2024 · upstream SIL OFL 1.1 | 504d6af6abb882acd912d47bafa383c4512a6c8c33635e4e8fb37111d9310941 |
| HANBatang.woff | HCR Batang / Regular | Hancom 2010–2017 · separate Hancom terms | b3192018e3bd4da76b29b0530f71c79fb6f465a2b7cd41308bc38f9a4ae09a6c |
| HCRDotum.woff | HCR Dotum / Regular | Hancom 2010–2017 · separate Hancom terms | 49bf312aec309ba88c3eb612c591c2d8e28b765c156c808691850137431bb1bf |

- Noto Sans KR: [provider metadata](https://raw.githubusercontent.com/google/fonts/main/ofl/notosanskr/METADATA.pb) and [OFL text](https://raw.githubusercontent.com/google/fonts/main/ofl/notosanskr/OFL.txt). The exact app assets are inherited byte-for-byte. The original variable TTF to static/web subset derivation is documented for Regular, but has not been reproduced for these exact bytes; see the embedded internal names above rather than relying on file names.
- Noto Serif KR: independent [provider metadata](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifkr/METADATA.pb), [provider OFL text](https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifkr/OFL.txt) and [Noto CJK Serif OFL](https://raw.githubusercontent.com/notofonts/noto-cjk/main/Serif/LICENSE). The provider OFL header credits Google (2012); its metadata and these files credit Adobe (2017–2024). Both credits are retained here. The exact historical WOFF2 derivation is not verified. Source family license confirmation does not establish exact file conversion history.
- The full SIL OFL 1.1 text is included as [public/fonts/OFL.txt](public/fonts/OFL.txt). Keep the notices with the fonts, do not sell the font files alone, and observe reserved-name conditions when modifying. The OFL includes its own warranty disclaimer.
- HCR: [Hancom notice and terms links](public/fonts/HCR-NOTICE.md), [Hancom's FAQ](https://www.hancom.com/support/faqCenter/faq/detail/2427), and the license text shown on Noonnu's [HCR Batang](https://noonnu.cc/font_page/654) and [HCR Dotum](https://noonnu.cc/font_page/123) pages (checked 2026-11-12). The terms allow individuals and companies to use the fonts in publications and other works and recommend crediting the source. Redistribution is subject to Hancom's conditions: distribution or modification for commercial purposes is not permitted. Hancom's own FAQ also restricts unauthorized modification. The application license gives no right to bundle these fonts for commercial redistribution; omit them or obtain separate permission from Hancom. The unchanged WOFFs are linked in the pages' webfont examples as [HANBatang.woff](https://cdn.jsdelivr.net/gh/projectnoonnu/noonfonts_2104@1.0/HANBatang.woff) and [HCRDotum.woff](https://cdn.jsdelivr.net/gh/projectnoonnu/noonfonts_four@1.0/HCRDotum.woff), matching the recorded Studio origins. This does not establish permission to convert, subset, or modify font binaries. These fonts are neither MIT nor OFL.
- The source snapshot contains Marked under [its notice](src/vendor/marked.LICENSE.md). The browser runtime carries the same notice in `licenses/MARKED-MIT.md`.

The full Google Fonts Noto Serif KR copyright and SIL OFL 1.1 text is included at [NotoSerifKR-OFL.txt](public/fonts/NotoSerifKR-OFL.txt). This does not identify the conversion history of the two bundled WOFF2 files.

The separate Host SDK archive includes its own LICENSE and NOTICE. Its sample manifest is bound to the matching Onedit runtime. The standalone runtime archive includes its own Core, Marked, dependency and font notices. The GitHub source license does not replace any of those terms.

### Noto Sans Symbols 2 (isolated layout trial)

Copyright 2022 The Noto Project Authors. SIL Open Font License 1.1; see
public/fonts/NotoSansSymbols2-OFL.txt. Unmodified googlefonts Regular TTF
from https://github.com/notofonts/symbols/releases/tag/NotoSansSymbols2-v2.008.
This asset is not a globally substituted family or a Windows/Hancom reference.

The OnAI Work mark in `public/brand/` identifies the product. The App source license does not grant trademark rights.
