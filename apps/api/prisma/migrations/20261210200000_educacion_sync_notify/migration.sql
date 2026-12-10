-- Aviso inmediato al confirmar: el proceso de fondo envía a WA y a Prospectia sin esperar la vuelta de 30 s.
-- Solo al encolar (alta o nueva revisión); los reintentos no avisan, esperan su hora.
CREATE FUNCTION notify_educacion_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('educacion_sync', TG_ARGV[0]);
  RETURN NULL;
END;
$$;

CREATE TRIGGER notify_educacion_wa_stage_sync
AFTER INSERT OR UPDATE OF revision ON "EducacionWaStageSync"
FOR EACH STATEMENT EXECUTE FUNCTION notify_educacion_sync('wa');

CREATE TRIGGER notify_educacion_prospectia_stage_sync
AFTER INSERT OR UPDATE OF revision ON "EducacionProspectiaStageSync"
FOR EACH STATEMENT EXECUTE FUNCTION notify_educacion_sync('prospectia');
