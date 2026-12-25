import sqlite3, json, sys
db = sqlite3.connect('/tmp/ms36/app/cfg/edgehill.db')
aid = 'smokecheck1'
folder = {'__cls': 'Folder', 'id': 'fINBOX', 'aid': aid, 'v': 1, 'path': 'INBOX', 'role': 'inbox'}
db.execute("INSERT INTO Folder (id,accountId,version,data,path,role,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?)",
  ('fINBOX', aid, 1, json.dumps(folder), 'INBOX', 'inbox', 1767261600, 1767261600))
msgs = [
  ('m1', 'Bob Jones', 'bob@example.com', 1767261600, '<div>Hi, can you come to dinner on Friday at 6pm? We are going to the Italian place.</div>'),
]
last = None
for mid, name, email, date, body in msgs:
    data = {'__cls': 'Message', 'id': mid, 'aid': aid, 'v': 1, 'hMsgId': f'<{mid}@example.com>', 'subject': 'Friday dinner', 'date': date,
            'from': [{'name': name, 'email': email}], 'to': [{'name': 'Smoke Check', 'email': 'smoke@example.invalid'}],
            'cc': [], 'bcc': [], 'replyTo': [], 'snippet': 'Hi, can you come to dinner', 'draft': False, 'unread': False,
            'starred': False, 'files': [], 'threadId': 't1', 'folder': folder, 'labels': []}
    db.execute("INSERT INTO Message (id,accountId,version,data,headerMessageId,subject,date,draft,unread,starred,threadId) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      (mid, aid, 1, json.dumps(data), data['hMsgId'], data['subject'], date, 0, 0, 0, 't1'))
    db.execute("INSERT INTO MessageBody (id,value,fetchedAt) VALUES (?,?,?)", (mid, body, date))
    db.execute("INSERT INTO MessageFolder (accountId,messageId,folderId,remoteUID) VALUES (?,?,?,?)", (aid, mid, 'fINBOX', 1))
    last = date
t = {'__cls': 'Thread', 'id': 't1', 'aid': aid, 'v': 1, 'subject': 'Friday dinner', 'snippet': 'Hi, can you come to dinner', 'unread': False,
     'starred': False, 'fmt': 1767261600, 'lmrt': 1767261600, 'lmst': 1767261600, 'inAllMail': True, 'attachmentCount': 0,
     'participants': [{'name': 'Bob Jones', 'email': 'bob@example.com'}], 'folders': [folder], 'labels': []}
db.execute("INSERT INTO Thread (id,accountId,version,data,subject,snippet,unread,starred,firstMessageTimestamp,lastMessageTimestamp,lastMessageReceivedTimestamp,lastMessageSentTimestamp,inAllMail,isSearchIndexed,participants,hasAttachments) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ('t1', aid, 1, json.dumps(t), 'Friday dinner', t['snippet'], 0, 0, last, last, last, None, 1, 0, json.dumps(t['participants']), 0))
db.execute("INSERT INTO ThreadCategory (id,value,inAllMail,unread,lastMessageReceivedTimestamp,lastMessageSentTimestamp) VALUES (?,?,?,?,?,?)", ('t1','fINBOX',1,0,last,None))
db.commit()
print('fixture ok')
