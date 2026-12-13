// Las escenas de ensayo (emergencias.origen = 'SIMULACION', db/escena.sh) no se listan ni se eligen por defecto en
// ninguna vista: solo se abren pidiéndolas con ?e=. VISIBLES filtra emergencias FINAL; NO_SIMULADA, cualquier tabla con
// emergencia_id.
export const VISIBLES = "origen != 'SIMULACION'";
export const NO_SIMULADA = "emergencia_id NOT IN (SELECT id FROM emergencias FINAL WHERE origen = 'SIMULACION')";
