export function editorFeedbackText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Keep unexpected faults intact. Only translate complete, known safe stops.
  switch (message.trim().replace(/^(?:Error:\s*)*(?:렌더링 오류:\s*)?(?:paragraph block:\s*)?/, "")) {
    case "일반 텍스트 붙여넣기는 2,000개 문단 이하만 지원합니다.":
      return "문단이 너무 많습니다. 2,000개 문단 이하로 나누어 붙여넣으세요.";
    case "일반 텍스트 붙여넣기 크기 제한은 1,000,000자입니다.":
      return "본문을 1,000,000자 이하로 나누어 붙여넣으세요.";
    case "붙여넣을 HTML의 문단 수가 너무 많습니다.":
      return "문단과 표가 많아 한 번에 붙일 수 없습니다. 문단이나 표를 나누어 복사하세요.";
    case "혼합 붙여넣기의 그림 크기 제한은 8 MiB입니다.":
    case "혼합 붙여넣기의 그림 크기 제한을 초과했습니다.":
      return "함께 붙일 그림이 8 MiB를 넘습니다. 그림을 나누어 복사하세요.";
    case "unsupported-cell-picture-owner":
    case "ambiguous-picture-affinity":
      return "기존 그림을 안전하게 유지할 위치를 확인하지 못했습니다. 빈 셀이나 개체가 없는 문단에 커서를 놓으세요.";
    case "locked-table-object":
      return "표가 보호되어 있습니다. 편집할 수 있는 다른 표나 본문을 선택하세요.";
    case "stale-object-selection":
    case "stale-table-revision":
    case "클립보드 대기 중 문서 또는 선택이 변경되어 작업을 취소했습니다.":
      return "문서 또는 선택이 변경되어 작업을 취소했습니다. 최신 내용을 확인한 뒤 대상을 다시 선택하세요.";
    case "사용 중인 스타일은 삭제할 수 없습니다.":
      return "사용 중인 스타일은 삭제할 수 없습니다. 먼저 해당 스타일을 사용하는 문단이나 글자에 다른 스타일을 적용하세요.";
    case "다른 스타일의 다음 스타일 참조가 있어 삭제할 수 없습니다.":
      return "다른 스타일의 ‘다음 스타일’로 지정돼 있습니다. 먼저 해당 스타일의 설정을 변경하세요.";
    case "보호된 셀에 참조된 스타일입니다.":
      return "보호된 셀에 연결된 스타일입니다. 기존 스타일을 유지하고 새 스타일을 만들어 사용하세요.";
    case "Expanded clipboard exceeds 16 MiB":
    case "Clipboard fragment exceeds 8 MiB":
    case "Clipboard XML complexity limit":
    case "Clipboard binary entry limit exceeded":
    case "클립보드 크기 제한은 8 MiB입니다.":
    case "클립보드 크기 제한을 초과했습니다.":
    case "HTML 클립보드 크기 제한을 초과했습니다.":
      return "복사할 내용이 너무 큽니다. 표나 그림을 나누어 복사해 주세요.";
    case "unsupported-fragment-fields":
      return "선택한 범위에 함께 옮길 수 없는 필드가 있습니다. 필드 전체를 선택하거나 해당 부분을 제외해 주세요.";
    case "unsupported-fragment-control":
    case "unsupported-cell-control":
    case "unsupported-table-properties":
      return "현재 서식을 보존할 수 없는 개체가 있습니다. 해당 개체를 따로 선택해 복사해 주세요.";
    case "unavailable-original-fragment-image":
      return "표시할 수 없는 그림의 원본을 클립보드로 옮길 수 없습니다. 그림을 제외하고 복사하거나 문서 사본을 저장하세요.";
    case "unavailable-or-oversize-fragment-image":
    case "damaged-or-oversize-fragment-image":
      return "그림을 읽을 수 없거나 복사할 수 있는 크기를 넘었습니다. 원본 그림을 확인하거나 복사 범위를 나눠 주세요.";
    case "invalid-clipboard-image-profile":
    case "unsupported-or-damaged-fragment-image":
      return "그림 형식이나 데이터를 확인할 수 없습니다. 해당 그림을 확인하거나 그림을 제외하고 복사해 주세요.";
    case "inconsistent-clipboard-table-placement":
      return "표의 배치 정보가 서로 다릅니다. 원본에서 ‘글자처럼 취급’ 설정을 확인한 뒤 다시 복사해 주세요.";
  }
  if (/^(?:렌더링 오류:\s*)?fragment-exceeds-owner-width$/.test(message.trim()))
    return "붙일 내용의 너비가 현재 영역의 안쪽 너비를 넘습니다. 더 넓은 셀이나 본문을 선택하세요.";
  if (/\bUNSUPPORTED_FILE_FORMAT\b/.test(message))
    return "파일을 열 수 없습니다. 지원하지 않는 형식이거나 파일이 손상됐을 수 있습니다. 원본 파일을 확인해 주세요.";
  // Only remove exception wrappers at the start of a user-facing reason.
  return message.trim().replace(/^(?:(?:Error|TypeError|RangeError|SyntaxError|DOMException|UnsupportedTableOperation|UnsupportedTableOwner):\s*|NOT_SUPPORTED[: ·]+)+/, "").trim() ||
    "현재 요청을 처리할 수 없습니다.";
}
