-- Pantallas abiertas de CRM Educación: la API reenvía este aviso a los navegadores (SSE) y recargan solas.
-- Por sentencia, sin datos: una conciliación masiva genera un solo aviso, no uno por fila.
-- 'wa' además vence la copia en memoria de la cola de mali-whatsapp.
CREATE FUNCTION notify_educacion_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('educacion_changed', TG_ARGV[0]);
  RETURN NULL;
END;
$$;

CREATE TRIGGER notify_educacion_opportunity_changed
AFTER INSERT OR UPDATE OF "stageSlug", "advisorEmail", "closedAt", "closeReason",
  "nextActionType", "nextActionAt", "nextActionOwnerEmail", "waCycleId", "prospectiaConversationId"
ON "EducacionOpportunity"
FOR EACH STATEMENT EXECUTE FUNCTION notify_educacion_changed('one');

CREATE TRIGGER notify_educacion_activity_changed
AFTER INSERT ON "EducacionCrmActivity"
FOR EACH STATEMENT EXECUTE FUNCTION notify_educacion_changed('one');

CREATE TRIGGER notify_educacion_sale_changed
AFTER INSERT OR UPDATE ON "EducacionSale"
FOR EACH STATEMENT EXECUTE FUNCTION notify_educacion_changed('one');

CREATE TRIGGER notify_educacion_channel_event
AFTER INSERT ON "EducacionChannelEvent"
FOR EACH STATEMENT EXECUTE FUNCTION notify_educacion_changed('wa');
