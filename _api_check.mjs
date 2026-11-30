
const B = 'http://localhost:8098';
let cookie = '';
const req = async (p, opts = {}) => {
  const r = await fetch(B + p, { ...opts, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...(opts.headers || {}) } });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (sc.length) cookie = sc[0].split(';')[0];
  let body = null; try { body = await r.json(); } catch {}
  return { code: r.status, body };
};
const o = {};
o.loginAdmin = (await req('/api/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin123' }) })).code;
const st = await req('/api/state');
o.state = st.code;
o.loans = st.body.state.loans?.length;
o.labs = st.body.state.labSchedules?.length;
o.loanFields = Object.keys(st.body.state.loans[0]).join(',');
o.schedFields = Object.keys(st.body.state.labSchedules[0]).join(',');
const add = await req('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_loan', payload: { itemName: 'Tang Crimping RJ45', itemId: 'inv-005', qty: 2, borrowerName: 'Uji Coba', borrowerClass: 'X TJKT 1' } }) });
o.addLoan = [add.code, add.body?.loan?.status]; const lid = add.body?.loan?.id;
const ret = await req('/api/action', { method: 'POST', body: JSON.stringify({ action: 'return_loan', payload: { id: lid } }) });
o.returnLoan = [ret.code, ret.body?.loan?.status, !!ret.body?.loan?.returnedAt];
const sch = await req('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_lab_schedule', payload: { labName: 'Lab RPL', day: 'Kamis', timeStart: '13:00', timeEnd: '15:00', className: 'XI RPL 2', teacher: 'Bu Sari', subject: 'Basis Data' } }) });
o.addLab = [sch.code, sch.body?.schedule?.status]; const sid = sch.body?.schedule?.id;
o.delLab = (await req('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_lab_schedule', payload: { id: sid } }) })).code;
o.delLoan = (await req('/api/action', { method: 'POST', body: JSON.stringify({ action: 'delete_loan', payload: { id: lid } }) })).code;
o.logAfter = st.body.state.logs.slice(0, 3).map(l => l.action);
cookie = '';
o.loginGuru = (await req('/api/login', { method: 'POST', body: JSON.stringify({ username: 'guru', password: 'guru123' }) })).code;
const f = await req('/api/action', { method: 'POST', body: JSON.stringify({ action: 'add_loan', payload: { itemName: 'X', borrowerName: 'Y' } }) });
o.guruAddLoan = [f.code, f.body?.error];
const gs = await req('/api/state');
o.guruState = [gs.code, gs.body.state.loans?.length, gs.body.state.labSchedules?.length, 'users' in gs.body.state];
console.log(JSON.stringify(o));
