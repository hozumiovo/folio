export function pageProgress(page: number, total: number, english: boolean) {
  return english ? `Page ${page} of ${total}` : `第 ${page} 页 / ${total}`;
}

export function sectionProgress(filled: number, total: number, english: boolean) {
  return english ? `${filled} of ${total} sections drafted` : `${filled} / ${total} 节已填写`;
}

export function pendingProgress(count: number, english: boolean) {
  return english ? `${count} pending` : `${count} 条待处理`;
}
