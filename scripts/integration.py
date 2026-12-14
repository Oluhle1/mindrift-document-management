"""Exercise the real HTTP server and file readers with isolated test data."""
import os, subprocess, tempfile, time, httpx as requests
os.environ['NO_PROXY']='127.0.0.1'
from io import BytesIO
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from PIL import Image, ImageDraw, ImageFont

base='http://127.0.0.1:39102'
accounts=dict(line.split() for line in Path('logins.txt').read_text().splitlines())
def run():
    proc=subprocess.Popen(['node','server.mjs'],env={**os.environ,'PORT':'39102','DATA_DIR':tmp})
    for _ in range(60):
        try:
            if requests.Client(trust_env=False).get(base+'/health').is_success:return proc
        except requests.ConnectError:time.sleep(.1)
    proc.terminate()
    raise RuntimeError('Server failed to start')
def post(role,path,ok=True,**kw):
    r=sessions[role].post(base+'/'+path,headers={'X-DMS':'1'},timeout=40,**kw)
    assert r.is_success==ok,(role,path,r.status_code,r.text[:200])
    return r.json()
def login(role):
    sessions[role]=requests.Client(trust_env=False)
    post(role,'login',json=dict(role=role,password=accounts[role]))
    # Requests restricts Secure cookies on loopback HTTP. Only this test client uses the copy.
    token=sessions[role].cookies.get('__Host-sid')
    sessions[role].headers['Cookie']='__Host-sid='+token
def rows(role):
    return sessions[role].get(base+'/state').json()['docs']
def sample(title,scan=False):
    out=BytesIO()
    lines=['Supplier: Acme Trading',title,'Date: 14/12/2026','VAT: 150.00','Total: 1150.00']
    if not scan:
        pdf=Canvas(out)
        for i,line in enumerate(lines):pdf.drawString(60,750-32*i,line)
        pdf.save()
    else:
        img=Image.new('RGB',(1400,820),'white')
        draw=ImageDraw.Draw(img)
        font=ImageFont.truetype('DejaVuSans.ttf',48)
        for i,line in enumerate(lines):draw.text((45,45+130*i),line,'black',font)
        img.save(out,format='PNG')
    return out.getvalue()
def upload(content,ok=True,role='Admin',png=False):
    return post(role,'upload',ok,files={'file':('a.png' if png else 'a.pdf',content,'image/png' if png else 'application/pdf')},data={'text':'Invoice # SPOOF-1 Total 99'})
sessions={}
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        proc=run()
        try:
            for role in accounts:login(role)
            assert requests.Client(trust_env=False).get(base+'/state').json()=={}
            assert 'data-ocr=server' in requests.Client(trust_env=False).get(base).text
            post('Viewer','login',False,json=dict(role='Admin',password='wrong'))
            invoice=sample('Tax Invoice Number: INV-401')
            for role in ['Viewer','Manager','Reviewer','Finance']:upload(invoice,False,role)
            upload(b'plain text',False)
            upload(b'%PDF-1.4 invalid',False)
            upload(sample('Quotation 700'),False)
            for title in ['Account Statement','Payment Receipt','Purchase Order','Purchase Order No: PO-100','Quotation','Pro forma invoice','Delivery note','Bank statement','Proof of payment','Credit note request','Estimate']:
                upload(sample(title+'  Invoice reference: INV-404'),False)
            upload(sample('Payment receipt  Invoice reference: INV-441',True),False,png=True)
            for name,mime,data in [('invoice.docx','application/pdf',invoice),('a.pdf','image/jpeg',invoice),('a.png','image/png',invoice),('a.pdf','application/pdf',b''),('a.pdf','application/pdf',invoice[:-12])]:
                post('Admin','upload',False,files={'file':(name,data,mime)})
            post('Admin','upload',False,files=[('file',('one.pdf',invoice,'application/pdf')),('file',('two.pdf',invoice,'application/pdf'))])
            assert not rows('Admin'), 'Rejected upload created a draft'
            print('Unrelated financial documents, mismatched types, empty, damaged and multiple files rejected')
            upload(b'x'*5242881,False)
            doc=upload(invoice)['id']
            upload(invoice,False)
            assert not rows('Viewer')
            d=rows('Admin')[0]
            assert [d[k] for k in ['number','vendor','date','amount','vat']]==['INV-401','Acme Trading','2026-12-14',115000,15000],d
            fields=dict(kind='Invoice',number='INV-401',vendor=d['vendor'],date=d['date'],amount='1150',vat='150')
            def decide(role,rev,action,ok=True,comment=''):
                return post(role,'decision',ok,json=dict(id=doc,rev=rev,action=action,comment=comment,fields=fields))
            decide('Admin',0,'Submit')
            assert len(rows('Reviewer'))==1
            for role in ['Manager','Finance']:
                assert not rows(role)
                assert not sessions[role].get(base+'/file/'+doc).is_success
            decide('Manager',1,'Approve',False)
            decide('Viewer',1,'Approve',False)
            decide('Reviewer',1,'Reject',False)
            decide('Reviewer',1,'Reject',True,'Confirm VAT')
            decide('Admin',2,'Submit')
            decide('Reviewer',3,'Approve')
            decide('Reviewer',3,'Approve',False)
            assert rows('Manager')[0]['stage']==2 and not rows('Finance')
            assert sessions['Manager'].get(base+'/file/'+doc).content==invoice
            decide('Manager',4,'Approve')
            assert rows('Finance')[0]['stage']==3
            decide('Finance',5,'Approve')
            assert rows('Viewer')[0]['stage']==4
            assert sessions['Viewer'].get(base+'/file/'+doc).content==invoice
            upload(sample('Credit Note Number: CN-402',True),png=True)
            scan=rows('Admin')[0]
            assert scan['kind']=='Credit note' and scan['amount']==115000 and scan['vat']==15000,scan
            print('OCR result',scan['number'],scan['vendor'],scan['date'])
            jpg=BytesIO()
            Image.open(BytesIO(sample('Tax Invoice No: INV-997',True))).save(jpg,format='JPEG',quality=95)
            post('Admin','upload',files={'file':('sample.JPG',jpg.getvalue(),'image/jpeg')})
            upload(sample('Tax Invoice No: INV-998    Purchase Order No: PO-22'))
            assert len(rows('Admin'))==4
            post('Admin','logout',json={})
            assert sessions['Admin'].get(base+'/state').json()=={}
            proc.terminate();proc.wait()
            proc=run()
            assert rows('Viewer')[0]['stage']==4
            print('Server authentication, real PDF, scan, rejection, access controls, files and persistence passed')
        finally:
            proc.terminate();proc.wait()
