import json, base64, pathlib
D = pathlib.Path(__file__).resolve().parent
b64 = lambda p: base64.b64encode((D / p).read_bytes()).decode()
LOGO = b64("logo.png")

CSS = f"""
@font-face{{font-family:Brico;src:url(data:font/woff2;base64,{b64('bricolage-grotesque-latin-800-normal.woff2')})}}
@font-face{{font-family:Plex;font-weight:400;src:url(data:font/woff2;base64,{b64('ibm-plex-sans-latin-400-normal.woff2')})}}
@font-face{{font-family:Plex;font-weight:600;src:url(data:font/woff2;base64,{b64('ibm-plex-sans-latin-600-normal.woff2')})}}
@font-face{{font-family:Plex;font-weight:700;src:url(data:font/woff2;base64,{b64('ibm-plex-sans-latin-700-normal.woff2')})}}
*{{margin:0;box-sizing:border-box}}
body{{width:1080px;height:1350px;overflow:hidden;font-family:Plex;color:#16130F}}
.s{{width:1080px;height:1350px;position:relative;padding:110px 96px;display:flex;flex-direction:column}}
.papel{{background:#F6F1E7;background-image:radial-gradient(#d9d1c1 2.2px,transparent 2.4px);background-size:36px 36px}}
.naranja{{background:#FD591D}}
.tinta{{background:#16130F;color:#F6F1E7}}
h1{{font-family:Brico;font-size:112px;line-height:.98;letter-spacing:-2px}}
h2{{font-family:Brico;font-size:84px;line-height:1.02;letter-spacing:-1.5px}}
p{{font-size:40px;line-height:1.38;max-width:860px}}
.m{{background:#FFD43B;padding:0 .12em;box-decoration-break:clone;-webkit-box-decoration-break:clone}}
.num{{font-family:Brico;font-size:230px;line-height:.8;color:#FD591D;margin-bottom:46px}}
.pie{{position:absolute;left:96px;right:96px;bottom:84px;display:flex;align-items:center;gap:18px;font-weight:600;font-size:30px}}
.pie img{{width:58px;height:58px}}
.pag{{margin-left:auto;font-weight:400;opacity:.6}}
.caja{{background:#fff;border:3px solid #16130F;border-radius:22px;padding:38px 44px;font-size:40px;line-height:1.5;margin-top:44px}}
.caja b{{font-weight:700}}
.cta{{display:inline-flex;align-items:center;gap:20px;background:#16130F;color:#F6F1E7;border-radius:999px;padding:26px 44px;font-size:42px;font-weight:600;margin-top:56px;align-self:flex-start}}
.cta span{{color:#FFD43B;font-weight:700}}
.tinta .cta{{background:#FFD43B;color:#16130F}}.tinta .cta span{{color:#16130F;font-weight:700}}.tinta .pie img{{outline:3px solid #F6F1E7;border-radius:14px}}
.web{{font-size:32px;margin-top:26px;font-weight:600}}
"""

def pie(n=None, total=None, claro=False):
    pg = f'<span class="pag">{n}/{total}</span>' if n else ""
    return f'<div class="pie"><img src="data:image/png;base64,{LOGO}">Mostrador{pg}</div>'

def pagina(cls, cuerpo):
    return f"<!doctype html><html><head><meta charset=utf-8><style>{CSS}</style></head><body><div class='s {cls}'>{cuerpo}</div></body></html>"

CTA = '<div class="cta">Pedí tu demo <span>388 436-9843</span></div><div class="web">mikiosko.com.ar</div>'

posts = {}

# A · 5 cosas que se comen la ganancia
A = [("naranja", '<div style="margin-top:auto"></div><h1>5 cosas que se comen la ganancia de tu kiosco</h1><p style="margin-top:44px;font-size:44px;font-weight:600">Y casi nunca las ves. Deslizá →</p><div style="margin-bottom:150px"></div>')]
items = [
 ("Precios viejos en la góndola", "El proveedor aumentó, vos pagaste más, pero el chocolate sigue a $1.200. Cada venta te deja menos."),
 ("Mercadería que se vence", "Lo que se vence en el depósito es plata que tirás. Y casi siempre aparece tarde."),
 ("Diferencias de caja", "Faltan $3.000 a la noche y nadie sabe por qué. Si pasa seguido, a fin de mes es mucha plata."),
 ("Gastos que no anotás", "Bolsas, hielo, el flete, la luz. Si no los sumás, creés que ganás más de lo que ganás."),
 ("No saber cuánto ganás de verdad", "Vender mucho no es ganar mucho. La cuenta es: ventas, menos costo, menos gastos."),
]
for i, (t, d) in enumerate(items, 1):
    A.append(("papel", f'<div class="num">{i}</div><h2>{t}</h2><p style="margin-top:40px">{d}</p>'))
A.append(("tinta", '<div style="margin-top:auto"></div><h2 style="color:#F6F1E7">Mostrador te ayuda con <span class="m" style="color:#16130F">las cinco</span>.</h2><p style="margin-top:36px;color:#F6F1E7">Caja, stock, vencimientos, gastos y ganancia real, en un solo lugar.</p>' + CTA + '<div style="margin-bottom:150px"></div>'))
posts["A-ganancia"] = A

# B · Recargo o margen
posts["B-margen"] = [
 ("naranja", '<div style="margin-top:auto"></div><h1>¿Le sumás 30% y ganás 30%?</h1><p style="margin-top:44px;font-size:44px;font-weight:600">No. Y la diferencia es plata. Deslizá →</p><div style="margin-bottom:150px"></div>'),
 ("papel", '<h2>Le sumás 30% al costo</h2><div class="caja">Costo: <b>$1.000</b><br>Precio: $1.000 + 30% = <b>$1.300</b><br>Ganancia: <b>$300</b></div><p style="margin-top:44px">Pero $300 sobre $1.300 es <span class="m"><b>23%</b></span> de lo que cobrás, no 30%.</p>'),
 ("papel", '<h2>Si querés ganar 30% de lo que cobrás</h2><div class="caja">Precio = costo ÷ 0,70<br>$1.000 ÷ 0,70 = <b>$1.429</b><br>Ganancia: <b>$429</b> (30% de $1.429)</div><p style="margin-top:44px">Para 25%: dividí por 0,75. Para 40%: dividí por 0,60.</p>'),
 ("tinta", '<div style="margin-top:auto"></div><h2 style="color:#F6F1E7">Mostrador te muestra el <span class="m" style="color:#16130F">margen real</span> de cada producto.</h2><p style="margin-top:36px;color:#F6F1E7">Y cuando cambia el costo, el precio mantiene tu margen.</p>' + CTA + '<div style="margin-bottom:150px"></div>'),
]

# C · Kiosco listo para las fiestas
C = [("naranja", '<div style="margin-top:auto"></div><h1>Tu kiosco, listo para las fiestas</h1><p style="margin-top:44px;font-size:44px;font-weight:600">4 cosas para revisar antes del 24. Deslizá →</p><div style="margin-bottom:150px"></div>')]
for i, (t, d) in enumerate([
 ("Bebidas frías y hielo", "Gaseosas, aguas, cervezas y hielo vuelan el 24 y el 31. Reforzá el pedido y llená la heladera desde temprano."),
 ("Horarios a la vista", "Avisá en la puerta y en tus redes qué días abrís y hasta qué hora. Te van a preguntar igual, pero menos."),
 ("Cambio y QR", "Billetes chicos y monedas desde temprano, y el QR de Mercado Pago a mano para no perder ventas."),
 ("Reponé con datos", "Mirá qué se vendió más el mes pasado y pedí en base a eso, no a ojo."),
], 1):
    C.append(("papel", f'<div class="num">{i}</div><h2>{t}</h2><p style="margin-top:40px">{d}</p>'))
C.append(("tinta", '<div style="margin-top:auto"></div><h2 style="color:#F6F1E7">Mostrador te arma la <span class="m" style="color:#16130F">lista de reposición</span> por proveedor.</h2><p style="margin-top:36px;color:#F6F1E7">Con lo que más vendés y lo que te falta.</p>' + CTA + '<div style="margin-bottom:150px"></div>'))
posts["C-fiestas"] = C

# D · Pregunta
posts["D-pregunta"] = [
 ("papel", '<div style="margin-top:auto"></div><h1>¿Qué fue lo que <span class="m">más vendiste</span> estas fiestas?</h1><p style="margin-top:48px;font-size:46px;font-weight:600">Contanos en los comentarios.</p><div style="margin-bottom:170px"></div>'),
]

out = {}
for k, slides in posts.items():
    n = len(slides)
    for i, (cls, body) in enumerate(slides, 1):
        pg = pie(i, n) if n > 1 else pie()
        html = pagina(cls, body + pg)
        if cls in ("naranja",):
            html = html.replace("<div class='s naranja'>", "<div class='s naranja'>")
        f = D / f"{k}-{i}.html"
        f.write_text(html)
        out.setdefault(k, []).append(str(f))
json.dump(out, open(D / "lista.json", "w"))
print({k: len(v) for k, v in out.items()})
