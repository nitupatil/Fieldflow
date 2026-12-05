<?php
namespace Database\Seeders;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
class DatabaseSeeder extends Seeder {
public function run(): void {
$roles=[['Super Admin','super_admin'],['Administrator','admin'],['Accountant','accountant'],['Order Manager','order_manager'],['Inventory Manager','inventory_manager'],['Delivery Manager','delivery_manager'],['Delivery Staff','delivery_staff'],['Viewer','viewer']];
foreach($roles as [$name,$code]) Role::firstOrCreate(['code'=>$code],['name'=>$name,'is_system'=>true]);
$modules=['dashboard'=>['view'],'customers'=>['view','create','update','delete'],'products'=>['view','create','update','delete'],'orders'=>['view','create','confirm','cancel','assign'],'inventory'=>['view','receive','transfer','adjust'],'jars'=>['view','transfer','reconcile','adjust'],'delivery'=>['view','assign','complete'],'payments'=>['view','collect','refund'],'accounts'=>['view','create_voucher','post_voucher','reports'],'purchases'=>['view','create','receive'],'staff'=>['view','create','update','permissions'],'settings'=>['view','update']];
foreach($modules as $module=>$actions) foreach($actions as $action){$code=$module.'.'.$action;Permission::firstOrCreate(['code'=>$code],['name'=>ucfirst(str_replace('_',' ',$action)).' '.ucfirst($module),'module'=>$module]);}
$email=env('AQUANIC_ADMIN_EMAIL');$password=env('AQUANIC_ADMIN_PASSWORD');
if($email && $password){$admin=User::firstOrCreate(['email'=>$email],['name'=>env('AQUANIC_ADMIN_NAME','Aquanic Super Admin'),'password'=>Hash::make($password),'status'=>'active']);$admin->roles()->syncWithoutDetaching([Role::where('code','super_admin')->value('id')]);}
}
}