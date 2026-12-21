INSERT INTO inventory_items (id,name) VALUES ('ingrediente_agotado','Sin stock');
UPDATE menu_items SET recipe='[{"inventoryItemId":"ingrediente_agotado","qty":1}]' WHERE id='agotado';
WITH recipes AS (SELECT jsonb_object_agg(id,CASE WHEN id='ingrediente_agotado' THEN 0 ELSE 100 END) AS stock FROM inventory_items)
INSERT INTO daily_inventory(date,start_time,initial_stock,current_stock)
SELECT current_date::text,now()-interval '15 minutes',stock,stock FROM recipes;
