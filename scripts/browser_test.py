from playwright.sync_api import sync_playwright
import threading,http.server
s=http.server.ThreadingHTTPServer(('127.0.0.1',8125),http.server.SimpleHTTPRequestHandler)
threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as w:
 b=w.chromium.launch(channel='chrome',args=['--no-sandbox'])
 p=b.new_page();p.set_default_timeout(8000);p.on('pageerror',lambda e:print('ERROR',e))
 p.goto('http://127.0.0.1:8125/docs/')
 def click(t):p.get_by_role('button',name=t,exact=True).click()
 def role(t):
  if p.locator('nav').count():click('Switch role')
  p.locator('select[name=role]').select_option(t);click('Open workspace →');p.wait_for_selector('nav')
 try:
  for t in ['invoice','credit note']:
   role('Admin');click('+ Upload');click('Try sample '+t);click('Submit');p.wait_for_selector('table')
   for r in ['Reviewer','Manager','Finance']:
    role(r);p.get_by_text('Inbox · 1',exact=True).wait_for();click('Open ↗');click('Approve');p.locator('[role=status]').wait_for()
  role('Viewer');p.reload();p.wait_for_selector('table');print(p.locator('body').inner_text());click('Reports');p.get_by_role('heading',name='Spending insights').wait_for();print(p.locator('body').inner_text()[:420])
  assert p.locator('span.s4').count()==2
  text=''.join(p.locator('body').inner_text().split())
  assert '1035' in text
  assert '-R' in text or '-ZAR' in text
 except Exception:
  print(p.locator('body').inner_text());raise
