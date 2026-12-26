# Samurái ASCII

- **Autor:** [soloronin.dev](https://www.instagram.com/soloronin.dev/)
- **Link:** [reel "Making my dream ASCII samurai game. Bamboo cutting test"](https://www.instagram.com/reel/DhFshL5tb66/)
- **Agregada:** 2026-12-26. Descrita a partir de tres capturas; el movimiento no se analizó.

## Qué se ve

Un bosque de noche construido con caracteres: un samurái de espaldas, su caballo, bambú para cortar, una cascada y un arroyo turquesa.

## Por qué funciona

1. **Los glifos siguen la forma.** No es una imagen pasada por una grilla. Los caracteres giran y se curvan con el volumen: anillos en el sombrero, trazos a lo largo de las ramas, mechones en la crin.
2. **Cada material tiene su alfabeto.** `/ \ |` para pasto y ramas, `=` y `#` para tejidos y armadura, `0 8 c o` para agua y tela.
3. **La densidad hace la luz.** Lo iluminado tiene más glifos y más brillo. La sombra es negro vacío, no gris.
4. **Poco color y con función.** Casi todo es blanco sobre negro. El color marca lo que importa: rojo en el lazo, turquesa en el agua, ámbar en el farol.
5. **Hay profundidad.** Glifos grandes y sueltos adelante, chicos y densos en el sujeto, niebla detrás.
6. **Quedan caracteres sueltos.** Un `8` o un `~` flotando recuerdan que todo es texto.

## Qué tomar para este sitio

- **Portal:** ya usa glifos según la dirección del anillo (`src/features/gate/glyphs.ts`). El paso siguiente es variar tamaño y densidad con la profundidad.
- **Alfabeto por lugar:** cada estrella o recuerdo con su propio juego de caracteres, para reconocerlo sin leer el nombre.
- **Un acento por escena,** sobre la paleta brasa actual.
- **Transiciones:** glifos que se sueltan de una forma y arman la siguiente.

## Qué no

- Copiar al samurái ni su escena: se toma la técnica.
- Usar ASCII en textos para leer o en botones.
- Animar miles de glifos sin medir: necesita versión liviana y respetar `prefers-reduced-motion`.
