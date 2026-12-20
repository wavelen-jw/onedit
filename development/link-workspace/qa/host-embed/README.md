# 공동편집 임베드 검증

계약은 ../../EMBED.md, 브라우저 연결은 example.ts에 있다. Node 22.23.1과 Chrome, 같은 버전의 SDK와 Link Workspace가 필요하다. 아래 경로는 절대 경로로 지정한다. 시험은 전용 루프백 서버만 사용하고 임의 사용자 파일은 받지 않는다. ONEDIT_FILE은 갈피 합성 team-v1.hwpx이며 SHA-256을 대조한다.

```bash
export KIT=/path/to/server SDK=/path/to/extracted/sdk/dist
export ONEDIT_FILE=/path/to/team-v1.hwpx EV=/path/to/new-evidence
node smoke.mjs
EV="$EV/502" DROP502=1 node smoke.mjs
```

기본 시험은 서버가 승인한 뒤 응답 소켓을 닫는다. 두 번째 시험은 같은 지점에서 502를 보낸다. 승인 전후 이력, 중복 전송, 다른 사용자·원문·권한·세대, 개인별 실행 취소, 저장 실패·경합, 서버 재기동을 확인한다. 갈피 계정 저장과 실제 모델은 사용하지 않는다. 임시 서버의 작업 폴더와 런처 정보는 공유하지 않는다.

1.7.23부터 동일한 환경에서 아래 항목도 확인한다. 새 방과 증거 디렉터리를 사용한다.

```bash
EV="$EV/rich" RICH=1 node smoke.mjs
EV="$EV/cell" CELL=1 node smoke.mjs
node --test-reporter=tap range.test.mjs
```

RICH는 승인 전후에 같은 본문 흐름의 앞 문단 길이가 두 번 변하는 경우와 혼합 서식 두 문단, CELL은 같은 셀 안에서 두 문단의 길이가 달라지는 경우를 확인한다. 각 시험은 승인·참여자 동기화·개인별 실행 취소와 다시 실행을 확인하고 HWPX 사본을 남긴다. range.test.mjs는 할당량 경계와 문자·문단 대응만 검사한다.

1.7.24 추가 시험은 공동편집 SDK·runtime·서버를 모두 바꾼 뒤 실행한다. 각 실행마다 새 방을 사용한다.

```bash
EV="$EV/grid" GRID=1 node smoke.mjs
EV="$EV/merge" MERGE=1 node smoke.mjs
EV="$EV/more" MORE=1 node smoke.mjs
EV="$EV/split" SPLIT=1 node smoke.mjs
EV="$EV/deep" DEEP=1 ONEDIT_FILE=/path/to/deep.hwpx node smoke.mjs
```

GRID는 셀 두 개와 잘못된 대체 배열, MERGE는 세로 병합 셀과 이웃 셀, MORE는 빈 셀 포함 네 곳과 승인 뒤 동료 입력·서버 재기동, SPLIT은 본문 문단 분할·결합, DEEP는 3단 표의 가장 안쪽 셀을 검사한다. DEEP의 입력은 지문이 고정된 합성 문서다. 승인 버튼과 대체 문안은 시험 호스트가 제공한다.

1.7.25에서 기존 방식대로 KIT와 SDK, EV를 지정하고 각 모드를 별도 방에서 실행한다. STRUCT는 기본 입력에서 여백 초과 거부를 확인하고 가로 용지에서는 열 추가 성공을 확인한다.

```bash
EV="$EV/struct" STRUCT=1 node smoke.mjs
EV="$EV/wide" STRUCT=1 WIDE=1 ONEDIT_FILE=fixtures/landscape25.hwpx node smoke.mjs
EV="$EV/cross" CROSS=1 DEEP=1 ONEDIT_FILE=fixtures/deep.hwpx node smoke.mjs
EV="$EV/locked" LOCKED=1 ONEDIT_FILE=fixtures/protect.hwpx node smoke.mjs
EV="$EV/large" LARGE=1 ONEDIT_FILE=fixtures/grid128.hwpx node smoke.mjs
```

1.7.26 추가 시험은 각 모드별로 별도 프로세스에서 실행한다. FIT=1은 team-v1.hwpx의 표 폭 유지, COMBO=1은 two26.hwpx의 두 표 동시 편집, BULK=1은 bulk26.hwpx의 256셀, LONGCELL=1은 long26.hwpx의 긴 셀 부분 교체이다. ONEDIT_FILE은 해당 합성 파일로 지정한다.

256셀 적용 직후 편집기 내부의 첫 결과 조회까지 모두 응답이 유실되는 상황은 아래와 같이 확인한다. DEEP은 이 조합에서 서두의 본문 입력과 열람자 검사를 생략한다. 요청 재전송 없이 같은 작업의 영수증을 조회하고 이력 증가량과 두 창의 실행 취소·다시 실행을 확인한다.

```bash
EV="$EV/receipt" BULK=1 DEEP=1 LOST_BOTH=1 ONEDIT_FILE=fixtures/bulk26.hwpx node smoke.mjs
```

1.7.27에서 team-v1.hwpx로 같은 표에 연속으로 구조 변경을 적용한다. 모든 선택은 원래 격자에서 만든다.

```bash
EV="$EV/same" SAME=1 node smoke.mjs
EV="$EV/tracks" TRACKS=1 node smoke.mjs
```

SAME은 행 추가와 세로 병합, 셀 나누기, 동료 입력 뒤 개인별 실행 취소와 재실행, 서버 재시작을 검증한다. TRACKS는 서로 떨어진 행 두 개를 삭제하고 열을 추가하면서 전체 폭을 유지한다. 새 행이 병합 안에 들어가는 경우와 새 열이 행 삭제 대상에 포함되는 경우는 두 편집창과 판본의 불변을 확인한다.

1.7.28에서 team-v1.hwpx로 후속 명령을 확인한다. STEPS는 원래 셀 반복과 생성 행의 병합·입력, DIVIDE는 네 칸으로 나누고 세 칸에 입력, COLUMNS는 추가 열 내부 분할 및 같은 결과에 다시 쓰기와 오래된 승인 거절을 검사한다.

```bash
EV="$EV/steps" STEPS=1 node smoke.mjs
EV="$EV/divide" DIVIDE=1 node smoke.mjs
EV="$EV/columns" COLUMNS=1 node smoke.mjs
```

1.7.29의 ROWCHAIN과 COLCHAIN은 team-v1.hwpx에서 원래 행·열 및 새 행의 삭제, 누락된 셀·소멸한 대상 거절과 재시작을 검사한다. SAFE는 protect.hwpx에서 보호 칸 제외와 상속된 빈 보호 셀의 쓰기 거절을, PARTS는 parts29.hwpx에서 중첩표 뒤 문단 수정과 이웃 셀 분할·새 값 입력을 함께 검사한다. 각각 해당 환경 변수와 ONEDIT_FILE을 지정한다.
