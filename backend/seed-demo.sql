-- Optional local catalog for trying Tomato Live.
INSERT INTO restaurants (id, name, latitude, longitude, is_open)
VALUES ('8e50a3f0-2500-4000-8000-000000000001', 'Tomato Live Demo Kitchen', 23.2599, 77.4126, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO menu_items (id, restaurant_id, name, price_cents, category, vegetarian, spicy, image_url)
VALUES
 ('8e50a3f0-2500-4000-8000-000000000011', '8e50a3f0-2500-4000-8000-000000000001', 'Paneer Tikka', 22900, 'Lunch', true, true, '/food/paneer-tikka.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000012', '8e50a3f0-2500-4000-8000-000000000001', 'Vegetable Biryani', 19900, 'Lunch', true, true, '/food/vegetable-biryani.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000013', '8e50a3f0-2500-4000-8000-000000000001', 'Masala Dosa', 12900, 'Breakfast', true, false, '/food/masala-dosa.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000014', '8e50a3f0-2500-4000-8000-000000000001', 'Chicken Curry', 24900, 'Dinner', false, true, '/food/chicken-curry.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000015', '8e50a3f0-2500-4000-8000-000000000001', 'Poha', 9900, 'Breakfast', true, false, '/food/poha.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000016', '8e50a3f0-2500-4000-8000-000000000001', 'Dal Tadka', 15900, 'Lunch', true, false, '/food/dal-tadka-plated.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000017', '8e50a3f0-2500-4000-8000-000000000001', 'Butter Chicken', 29900, 'Dinner', false, false, '/food/butter-chicken.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000018', '8e50a3f0-2500-4000-8000-000000000001', 'Chicken Tikka', 26900, 'Lunch', false, true, '/food/chicken-tikka.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000019', '8e50a3f0-2500-4000-8000-000000000001', 'Chicken Biryani', 27900, 'Lunch', false, true, '/food/chicken-biryani-plated.jpg')
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, image_url=EXCLUDED.image_url;

-- Additional dishes inspired by the Bhopal dining references.
INSERT INTO menu_items (id, restaurant_id, name, price_cents, category, vegetarian, spicy, image_url)
VALUES
 ('8e50a3f0-2500-4000-8000-000000000020','8e50a3f0-2500-4000-8000-000000000001','Margherita Pizza',24900,'Dinner',true,false,'/food/pizza.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000021','8e50a3f0-2500-4000-8000-000000000001','Cheeseburger',19900,'Lunch',false,false,'/food/cheeseburger.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000022','8e50a3f0-2500-4000-8000-000000000001','Vegetarian Thali',22900,'Lunch',true,false,'/food/vegetarian-thali.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000023','8e50a3f0-2500-4000-8000-000000000001','Paneer Curry & Naan',25900,'Dinner',true,true,'/food/paneer-naan.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000024','8e50a3f0-2500-4000-8000-000000000001','Vegetable Hakka Noodles',18900,'Lunch',true,true,'/food/hakka-noodles.jpg'),
 ('8e50a3f0-2500-4000-8000-000000000025','8e50a3f0-2500-4000-8000-000000000001','Chocolate Cake',14900,'Dessert',true,false,'/food/chocolate-cake.jpg')
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, image_url=EXCLUDED.image_url;
