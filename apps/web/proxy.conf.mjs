// En dev local la API corre en localhost:8080; en Docker dev, en el servicio 'api'.
// Mismo origen => la cookie de sesion viaja sin lios de CORS.
const target = process.env.API_PROXY_TARGET ?? 'http://localhost:8080';

export default {
  '/api': { target, changeOrigin: false },
  '/healthz': { target, changeOrigin: false },
};
