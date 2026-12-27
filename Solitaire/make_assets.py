"""Creates the icon and Windows version resource used to build the .exe."""
from PIL import Image, ImageDraw
S = 512
im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
d.rounded_rectangle([8, 8, S - 8, S - 8], 90, fill=(11, 107, 58, 255), outline=(255, 213, 74, 255), width=18)
w = (255, 255, 255, 255)
d.polygon([(256, 80), (100, 270), (256, 320), (412, 270)], fill=w)
d.ellipse([92, 210, 276, 390], fill=w)
d.ellipse([236, 210, 420, 390], fill=w)
d.polygon([(256, 290), (200, 440), (312, 440)], fill=w)
im.save("release/solitaire.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
open("release/version_info.txt", "w").write("""VSVersionInfo(
  ffi=FixedFileInfo(filevers=(1,0,0,0), prodvers=(1,0,0,0), mask=0x3f, flags=0x0, OS=0x40004, fileType=0x1, subtype=0x0, date=(0, 0)),
  kids=[StringFileInfo([StringTable('040904B0', [
    StringStruct('CompanyName', 'CA Randal Rodrigues'),
    StringStruct('FileDescription', 'Classic Solitaire - Developed by CA Randal Rodrigues'),
    StringStruct('FileVersion', '1.0.0'),
    StringStruct('InternalName', 'Solitaire'),
    StringStruct('LegalCopyright', 'Developed by CA Randal Rodrigues'),
    StringStruct('OriginalFilename', 'Solitaire.exe'),
    StringStruct('ProductName', 'Classic Solitaire'),
    StringStruct('ProductVersion', '1.0.0')])]),
  VarFileInfo([VarStruct('Translation', [1033, 1200])])])
""")
