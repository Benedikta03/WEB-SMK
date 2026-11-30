#!/usr/bin/env bash
# uji backend loans + labSchedules (server harus jalan di 8098)
set -e
B=http://localhost:8098
curl -s -c .cj.json -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin123"}' -o /dev/null -w 'LOGIN_ADMIN=%{http_code}\n' $B/api/login
curl -s -b .cj.json -o .s.json -w 'STATE=%{http_code}\n' $B/api/state
node -e "const s=require('./.s.json');console.log('loans='+s.state.loans.length+' labs='+s.state.labSchedules.length);console.log('fields='+Object.keys(s.state.loans[0]).join(','))"
curl -s -b .cj.json -H 'Content-Type: application/json' -d '{"action":"add_loan","payload":{"itemName":"Tang Crimping RJ45","itemId":"inv-005","qty":2,"borrowerName":"Uji Coba","borrowerClass":"X TJKT 1"}}' -o .a.json -w 'ADD_LOAN=%{http_code}\n' $B/api/action
LID=$(node -e "console.log(require('./.a.json').loan.id)")
curl -s -b .cj.json -H 'Content-Type: application/json' -d "{\"action\":\"return_loan\",\"payload\":{\"id\":\"$LID\"}}" -o .r.json -w 'RETURN_LOAN=%{http_code}\n' $B/api/action
node -e "const r=require('./.r.json').loan;console.log('returnStatus='+r.status+' returnedAt='+!!r.returnedAt)"
curl -s -b .cj.json -H 'Content-Type: application/json' -d '{"action":"add_lab_schedule","payload":{"labName":"Lab RPL","day":"Kamis","timeStart":"13:00","timeEnd":"15:00","className":"XI RPL 2","teacher":"Bu Sari","subject":"Basis Data"}}' -o .c.json -w 'ADD_LAB=%{http_code}\n' $B/api/action
SID=$(node -e "console.log(require('./.c.json').schedule.id)")
curl -s -b .cj.json -H 'Content-Type: application/json' -d "{\"action\":\"delete_lab_schedule\",\"payload\":{\"id\":\"$SID\"}}" -o /dev/null -w 'DEL_LAB=%{http_code}\n' $B/api/action
curl -s -b .cj.json -H 'Content-Type: application/json' -d "{\"action\":\"delete_loan\",\"payload\":{\"id\":\"$LID\"}}" -o /dev/null -w 'DEL_LOAN=%{http_code}\n' $B/api/action
curl -s -c .g.json -H 'Content-Type: application/json' -d '{"username":"guru","password":"guru123"}' -o /dev/null -w 'LOGIN_GURU=%{http_code}\n' $B/api/login
curl -s -b .g.json -H 'Content-Type: application/json' -d '{"action":"add_loan","payload":{"itemName":"X","borrowerName":"Y"}}' -o .f.json -w 'GURU_ADD_LOAN=%{http_code}\n' $B/api/action
node -e "console.log('guruErr='+require('./.f.json').error)"
curl -s -b .g.json -o .gs.json -w 'GURU_STATE=%{http_code}\n' $B/api/state
node -e "const s=require('./.gs.json').state;console.log('guruUsersHidden='+(s.users===undefined)+' guruLoans='+s.loans.length+' guruLabs='+s.labSchedules.length)"
node -e "const s=require('./.s.json');console.log('audit='+s.state.logs.slice(0,3).map(l=>l.action).join(','))"
rm -f .cj.json .s.json .a.json .r.json .c.json .g.json .f.json .gs.json
