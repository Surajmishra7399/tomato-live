// Public demonstration menu from backend/seed-demo.sql. Never used for checkout.
const restaurantId='8e50a3f0-2500-4000-8000-000000000001';
const rows:[string,string,number,string,boolean,boolean,string][]=[
  ['011','Paneer Tikka',229,'Lunch',true,true,'paneer-tikka.jpg'],
  ['012','Vegetable Biryani',199,'Lunch',true,true,'vegetable-biryani.jpg'],
  ['013','Masala Dosa',129,'Breakfast',true,false,'masala-dosa.jpg'],
  ['014','Chicken Curry',249,'Dinner',false,true,'chicken-curry.jpg'],
  ['015','Poha',99,'Breakfast',true,false,'poha.jpg'],
  ['016','Dal Tadka',159,'Lunch',true,false,'dal-tadka-plated.jpg'],
  ['017','Butter Chicken',299,'Dinner',false,false,'butter-chicken.jpg'],
  ['018','Chicken Tikka',269,'Lunch',false,true,'chicken-tikka.jpg'],
  ['019','Chicken Biryani',279,'Lunch',false,true,'chicken-biryani-plated.jpg'],
  ['020','Margherita Pizza',249,'Dinner',true,false,'pizza.jpg'],
  ['021','Cheeseburger',199,'Lunch',false,false,'cheeseburger.jpg'],
  ['022','Vegetarian Thali',229,'Lunch',true,false,'vegetarian-thali.jpg'],
  ['023','Paneer Curry & Naan',259,'Dinner',true,true,'paneer-naan.jpg'],
  ['024','Vegetable Hakka Noodles',189,'Lunch',true,true,'hakka-noodles.jpg'],
  ['025','Chocolate Cake',149,'Dessert',true,false,'chocolate-cake.jpg']
];
export const demoFoods=rows.map(([suffix,name,price,category,vegetarian,spicy,image])=>({
  id:'8e50a3f0-2500-4000-8000-000000000'+suffix,restaurant_id:restaurantId,name,price,category,vegetarian,spicy,
  restaurant:'Tomato Live Demo Kitchen',image_url:'/food/'+image
}));
