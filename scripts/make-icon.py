from PIL import Image
im = Image.open('web/public/logo.png').convert('RGBA')
im.save('assets/app.ico', sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128)])
print('icon written', im.size)
