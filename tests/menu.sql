INSERT INTO menu_items (id,name,category,price,ingredients,preparation_time,display_order) VALUES
('1','Dogo Clásico','dogo',45,ARRAY['pan','salchicha','tomate'],4,1),
('2','Hamburguesa Sencilla','hamburguesa',69,ARRAY['pan','carne','queso'],7,2),
('1764465831206','Dogotote','dogo_especial',69,ARRAY['pan','salchicha doble'],6,3),
('1751431990248','Burrito Especial','burrito',72,ARRAY['tortilla','bistec'],7,4),
('1751432076532','Refresco','bebida',28,'{}',1,5),
('agotado','Sin existencias','dogo',45,'{}',1,6);
INSERT INTO extras (id,name,price) VALUES ('queso','Queso',10),('tocino','Tocino',15);
INSERT INTO waiters (id,name) VALUES ('demo','Mesero de prueba');
