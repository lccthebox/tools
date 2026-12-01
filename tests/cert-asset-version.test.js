const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
test('학생 폼은 현재 규칙 바이트의 해시 버전을 읽어 이전 캐시와 섞이지 않는다',()=>{
 const root=path.resolve(__dirname,'..'),rules=fs.readFileSync(path.join(root,'cert/form-rules.js')),html=fs.readFileSync(path.join(root,'cert/index.html'),'utf8');
 const version=createHash('sha256').update(rules.toString('utf8').replaceAll('\r\n','\n')).digest('hex').slice(0,16);assert.ok(html.includes(`./form-rules.js?v=${version}`));assert.equal(typeof require('../cert/form-rules').requestData,'function');
});
