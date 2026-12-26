/** For the owner, when the entries could not be read. Anyone else never gets this far. */
export function Unavailable() {
  return (
    <div className="st-opening" role="alert">
      <p>No pudimos leer tus entradas. Nada se perdió: vuelve a cargar la página en un momento.</p>
    </div>
  )
}
