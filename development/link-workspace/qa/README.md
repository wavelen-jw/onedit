# 공동편집 서버 회귀 검사

합성 문서를 생성할 때는 프로젝트 가상 환경에서 `python3 -m pip install --require-hashes -r requirements.txt`로
고정된 XML 파서를 설치하세요. 조립한 검사 폴더에서는 같은 목록이 `qa/requirements.txt`에 있습니다.
공동편집 서버를 실행할 때는 이 Python 도구를 사용하지 않습니다.

일반 편집과 공동편집에 같은 명령을 실행해 보려면 저장소 루트에서 `ONEDIT_BUILD=<빌드된 런타임 절대 경로> node tests/command-transaction.test.mjs`를 실행합니다. 이 검사는 실제 Core를 사용하고 전송과 결과 검증만 대체해 실패 시 원문 복구, 이중 적용 방지, 한글 조합과 커서 위치를 확인합니다. `npm run check:candidate`에도 포함됩니다.

저장소 루트에서 `node development/link-workspace/assemble.mjs <빌드된 런타임 폴더> <새 검사 폴더>`를 실행하고 새 검사 폴더로 이동합니다. 서버 실행 ZIP에는 시험용 장애 주입 모듈이 들어가지 않습니다.

동봉된 합성 문서의 절대 경로를 `ONEDIT_FILE`에 설정한 뒤 아래 명령을 실행합니다. 마지막 검사는 이 프로세스에서만 기록 작업자를 SQLite 반영 전후에 강제로 종료합니다. 서버를 평소처럼 실행할 때는 이 옵션을 사용하지 않습니다.

```sh
node model-test.mjs
node editor-test.mjs
node history-test.mjs
node runtime-test.mjs
node pool-test.mjs
node --import ./qa/fault.mjs qa/crash-test.mjs
```

공동작성.hwpx를 그대로 지정한 상태에서 아래 명령으로 중첩 표와 보호 셀을 포함한 합성 문서를 만듭니다. 일반 편집 명령과 공동편집 서버의 HWPX 바이트, 다시 연 문서의 페이지별 글, 재시작 뒤 결과를 대조합니다. 보호 셀 접근, 이미 바뀐 위치로 온 명령과 글자가 잘리는 분할도 확인합니다.

```sh
export ONEDIT_TABLE_FIXTURES="$(mktemp -d)"
python3 qa/table-fixtures.py
node parity-test.mjs
```

대규모 검사는 기존 공개 시험 문서 156760012.hwpx의 경로로 `ONEDIT_FILE`을 변경해야 합니다. SHA-256이 `d8905e1917b4584b543a5b9dd6a5ea62941e9140405be2972c0fc117a33a5c47`인 입력만 사용합니다. Linux와 Node.js 22.23.1, openssl, unzip에서 확인했습니다. 아래 명령의 인자는 방 수(12, 125 또는 500), 새 결과 파일 경로, 문서 작업자 수입니다. 500개 방은 충분한 메모리와 열린 파일 수 한도를 확보한 격리 환경에서 실행하세요.

```sh
node qa/scale.mjs 12 small.json 2
(ulimit -Sn 16384 && node qa/scale.mjs 500 scale.json 4)
```

서버와 부하 발생기는 서로 다른 프로세스로 실행됩니다. 각 방의 클라이언트 10개가 원본 전체를 받아 확인한 뒤 모든 변경을 순서대로 수신하는지 검사합니다. 입력 지연은 전송부터 마지막 참여자가 확정본을 받을 때까지입니다. 저장 사본 10개는 ZIP 무결성, 재열기, 본문·표 셀·나머지 영역까지 확인합니다. 동일한 공개 원본을 재사용하므로 서로 다른 대형 문서 수백 개의 처리 용량이나 실제 인터넷 지연을 의미하지 않습니다.

매번 다른 입력을 사용하려면 위 명령 실행 전에 동봉한 `공동작성.hwpx`의 경로를 `ONEDIT_SMALL_FILE`로 지정합니다. 파일 SHA-256을 확인하고 1쪽과 10쪽 서식의 본문에 서로 다른 번호를 넣어 시험합니다. 부하 측정 전에 원본을 메모리에서 만들고 해시가 모두 다른지 확인합니다. 각 참여자가 자신의 방 번호가 들어 있는 원문을 받았는지도 대조합니다. 두 서식을 변형한 시험이며 500개 독립 서식의 호환성 검사와는 범위가 다릅니다.

서식과 구조 검사는 본문과 셀의 속성, 줄·칸 변경, 병합과 나누기, 변경 전 주소 거부, 작업자 재시작과 개인별 실행 취소를 확인합니다. 크기 검사는 저장한 사본에서 열 너비 변화량도 대조합니다.

`parity-test.mjs`는 일반 편집 명령으로 생성한 HWPX를 서버의 확정본과 대조합니다. 3단 중첩 표의 너비·높이, 떠 있는 표 삽입, 그림 복사와 속성 변경, 글상자 입력과 크기 변경을 검사합니다. 다른 참여자의 후속 작업에 영향을 주는 실행 취소나 이전 개체를 대상으로 한 요청이 거절되면 기록과 파일이 그대로인지 확인합니다.

## 공통 편집 명령과 대상 추적

일반 편집기의 `Command`를 수정하면 저장소 루트에서 `node scripts/command-contract.mjs --write`로 전송 가능한 데이터 형태를 갱신합니다. 빌드가 생성물과 타입의 일치를 검사합니다. 명령의 동작은 일반 편집기에만 구현합니다. 일반 데이터는 같은 명령 실행과 변경 내역 비교를 거칩니다. 문서에 묶인 핸들, 클립보드 데이터, 새로운 종류의 편집 대상은 전송 가능 여부와 수신 측 재결합을 따로 검토합니다.

Core의 문단·셀·개체 핸들은 각 인스턴스에서만 유효합니다. `edit-entities.ts`는 원본 구조와 생성 작업에 따라 공동 문서에서 사용하는 ID를 부여합니다. `edit-fields.ts`가 남아 있는 편집 영역과 입력 이력을 연결합니다. 수신자는 같은 명령을 실행한 뒤 대상과 변경 내역을 대조합니다. 삭제된 대상, 선행 변경에 의존하는 취소, 결과 불일치는 적용하지 않습니다. 저장된 HWPX에는 공동편집 ID를 추가하지 않습니다.

위에서 만든 검사 폴더에서 동봉한 공동작성.hwpx를 사용합니다. Chrome과 Python 3가 필요합니다. 각 브라우저 검사는 두 참여자가 실제 화면에서 링크로 접속합니다. 재실행은 새 기록 이름으로 합니다.

```sh
export ONEDIT_FILE=/absolute/path/공동작성.hwpx
export ONEDIT_TABLE_FIXTURES="$(mktemp -d)"
python3 qa/table-fixtures.py
node fit-fixture.mjs
node transaction-test.mjs
mkdir -p output/playwright
node compare-browser.mjs same1
node style-fixture.mjs
ONEDIT_FILE="$ONEDIT_TABLE_FIXTURES/styled.hwpx" node compare-browser.mjs mixedstyle1
for test in find input edges guard combo merged dropdel fit create outer adjacent; do
  node commands-browser.mjs "${test}1" || exit 1
done
node identity-browser.mjs row1
node paragraph-browser.mjs move1
node concurrent-browser.mjs format1
node selection-browser.mjs select1
node clipboard-browser.mjs clipboard1
node pastepeer-browser.mjs pastepeer1
node pastepeer-browser.mjs lines1
node soft-browser.mjs soft1
for test in grip gripinline gripdeep gripfloat; do node grip-browser.mjs "${test}1"; done
for test in asset reload quota; do node asset-browser.mjs "${test}1"; done
```

줄 추가와 문단 이동 중 다른 참여자의 입력, 서로 다른 위치의 서식 변경, 셀 블록과 그림 선택 보존을 검사합니다. 각 결과는 `output/playwright/<기록 이름>/result.json`에 남습니다. 이 폴더에는 시험용 접속 정보가 있으므로 폴더 전체를 공유하지 마세요.

한 줄과 여러 줄의 일반 텍스트를 붙여넣는 동안 다른 창에서 같은 본문과 셀을 수정합니다. 줄바꿈 앞뒤의 동료 입력과 개인별 실행 취소·다시 실행 결과를 두 저장본에서 대조합니다.

표 이동은 글자처럼 취급한 표, 2단과 3단 표, 떠 있는 중첩 표의 손잡이를 실제로 끌어 확인합니다. 이동 전후·취소·재실행 시 두 창의 HWPX를 독립적으로 열고 셀 위치와 지문을 대조합니다. 별도 명령 검사에서는 같은 셀 안의 이동, 잘못된 목적지, 새 구역, 모양 복사, 변조된 클립보드, 8MiB 경계와 초과 입력도 검사합니다.

그림 검사는 합성 PNG를 사용합니다. reload는 서버 반영 전에 새로고침하고 복구된 명령이 한 번만 실행되는지 확인합니다. quota는 임시 브라우저 프로필의 해당 사이트 저장 공간만 채우고, 실패한 삽입을 취소한 뒤 정상 입력이 이어지는지 확인합니다.


`compare-browser.mjs`는 같은 합성 문서를 독립 편집기와 공동편집 방에서 엽니다. 같은 키와 메뉴를 사용해 찾기·바꾸기, 구역 시작의 글자와 탭, 쪽 나눔과 합치기, 빠른 삽입, 전체 교체와 실행 취소를 비교합니다. 매 단계 독립 창·소유자·참여자가 다운로드한 HWPX 세 개의 CRC와 재열기 결과를 검사하고 파일 전체가 같은지 확인합니다. 혼합 서식 문단은 첫 글자와 뒤쪽 글자에 다른 모양을 적용하고 본문·셀 전체를 직접 입력하거나 Ctrl+V로 바꿉니다. 실행 취소 후에는 참여자끼리의 비교와 별도로 최초 파일 지문과 글자 위치·화면 출력을 확인합니다.

`commands-browser.mjs`는 찾기·바꾸기, 빠른 삽입, Tab, 쪽 나눔, 여러 문단에 걸친 입력과 한글 조합 취소, 보호 영역, 표와 셀 속성, 그림 끌어 놓기와 인접 입력, 한 쪽 맞춤, 중첩 표 앞뒤 편집과 삭제 확인을 검사합니다. 실제 변경이 발생하면 두 창의 문서 내용과 서버의 변경 횟수를 확인합니다. 다운로드 검사에서는 두 사본의 ZIP CRC를 확인하고 개별 재열기 후 내용과 속성, 파일 지문을 비교합니다. `fit-fixture.mjs`는 기본 조판으로 두 쪽이 되는 합성 보고서를 만듭니다.
