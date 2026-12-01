/** Replace only the existing handleRequest_ function after review.
 * Uses the existing getSheet_ and 12 columns; no credentials or mail changes.
 * _requestId/_requestFingerprint are internal details metadata.
 */
function handleRequest_(d) {
  const requestId = String(d.requestId || '');
  if (requestId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return {ok:false,error:'신청 번호가 올바르지 않습니다. 페이지를 새로 열어 주세요.'};
  }
  let details;
  try { details = JSON.parse(d.details || '{}'); } catch (_) { return {ok:false,error:'상세정보 형식을 확인해 주세요.'}; }
  if (!details || Array.isArray(details) || typeof details !== 'object') return {ok:false,error:'상세정보 형식을 확인해 주세요.'};
  delete details._requestId;
  delete details._requestFingerprint;
  const fingerprint = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify([d.name,d.birth,d.phone,d.email,d.course,d.period,d.docs,d.docKeys,details,d.memo || ''])));
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('접수 처리 중입니다. 접수 여부를 확인한 뒤 다시 시도해 주세요.');
  try {
    const sh = getSheet_();
    const lastRow = sh.getLastRow();
    if (requestId && lastRow > 1) {
      const existing = sh.getRange(2,10,lastRow-1,1).createTextFinder(requestId).matchCase(true).matchEntireCell(false).findAll();
      for (const cell of existing) {
        let previous;
        try { previous = JSON.parse(cell.getValue() || '{}'); } catch (_) { continue; }
        if (previous && previous._requestId === requestId) {
          if (previous._requestFingerprint !== fingerprint) return {ok:false,error:'이미 접수된 신청 번호입니다. 기존 접수 내용을 관리자에게 확인해 주세요.'};
          return {ok:true,duplicate:true};
        }
      }
      details._requestId = requestId;
      details._requestFingerprint = fingerprint;
    } else if (requestId) {
      details._requestId = requestId;
      details._requestFingerprint = fingerprint;
    }
    const serialized = JSON.stringify(details);
    if (serialized.length > 48000) return {ok:false,error:'상세정보가 너무 큽니다. 서명을 간단히 입력해 주세요.'};
    const ts = Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd HH:mm');
    const literal = value => /^[\s]*[=+@-]/.test(String(value || '')) ? "'" + String(value) : String(value || '');
    sh.appendRow([ts,d.name,d.birth,d.phone,d.email,d.course,d.period,d.docs,d.docKeys,serialized,d.memo || '','대기'].map(literal));
    SpreadsheetApp.flush();
    return {ok:true};
  } finally { lock.releaseLock(); }
}
