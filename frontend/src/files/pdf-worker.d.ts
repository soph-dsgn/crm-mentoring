// Vite turns a `?url` import into the hashed URL of the emitted file.
declare module 'pdfjs-dist/build/pdf.worker.min.mjs?url' {
  const src: string
  export default src
}
