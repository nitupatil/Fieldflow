<?php
namespace Database\Seeders;
use App\Models\Permission;
use App\Models\JarType;
use App\Models\ProductCategory;
use App\Models\Role;
use App\Models\Unit;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $roles = [
            ['Super Admin','super_admin'], ['Administrator','admin'], ['Accountant','accountant'],
            ['Order Manager','order_manager'], ['Inventory Manager','inventory_manager'],
            ['Delivery Manager','delivery_manager'], ['Delivery Staff','delivery_staff'], ['Viewer','viewer'],
        ];
        foreach ($roles as [$name,$code]) Role::firstOrCreate(['code'=>$code],['name'=>$name,'is_system'=>true]);

        $modules = [
            'dashboard'=>['view'],'leads'=>['view','create','update','convert'],'customers'=>['view','create','update','delete'],'products'=>['view','create','update','delete'],
            'orders'=>['view','create','confirm','cancel','assign'],'inventory'=>['view','receive','transfer','adjust'],
            'jars'=>['view','transfer','reconcile','adjust'],'delivery'=>['view','assign','complete'],
            'payments'=>['view','collect','refund'],'accounts'=>['view','create_voucher','post_voucher','reports'],
            'purchases'=>['view','create','receive'],'suppliers'=>['view','create','update'],'staff'=>['view','create','update','permissions'],'settings'=>['view','update'],
        ];
        foreach ($modules as $module=>$actions) foreach ($actions as $action) {
            $code=$module.'.'.$action;
            Permission::firstOrCreate(['code'=>$code],['name'=>ucfirst(str_replace('_',' ',$action)).' '.ucfirst($module),'module'=>$module]);
        }

        $allCodes=Permission::query()->pluck('code')->all();
        $rolePermissions=[
            'admin'=>$allCodes,
            'accountant'=>['dashboard.view','customers.view','products.view','orders.view','inventory.view','jars.view','payments.view','accounts.view','accounts.create_voucher','accounts.post_voucher','accounts.reports','purchases.view','suppliers.view'],
            'order_manager'=>['dashboard.view','leads.view','leads.create','leads.update','leads.convert','customers.view','customers.create','customers.update','products.view','orders.view','orders.create','orders.confirm','orders.cancel','orders.assign','delivery.view'],
            'inventory_manager'=>['dashboard.view','products.view','products.create','products.update','inventory.view','inventory.receive','inventory.transfer','inventory.adjust','jars.view','jars.transfer','jars.reconcile','jars.adjust','purchases.view','purchases.create','purchases.receive','suppliers.view','suppliers.create','suppliers.update'],
            'delivery_manager'=>['dashboard.view','customers.view','orders.view','orders.assign','delivery.view','delivery.assign','delivery.complete','jars.view','jars.transfer','payments.view','payments.collect'],
            'delivery_staff'=>['dashboard.view','customers.view','delivery.view','delivery.complete','jars.view','jars.transfer','payments.collect'],
            'viewer'=>array_values(array_filter($allCodes,fn($code)=>str_ends_with($code,'.view'))),
        ];
        foreach($rolePermissions as $roleCode=>$codes){
            $role=Role::where('code',$roleCode)->first();
            $role->permissions()->sync(Permission::whereIn('code',$codes)->pluck('id'));
        }

        foreach([['Drinking Water','water'],['Reusable Jars','jars'],['Other Products','other'],['Services','services']] as [$name,$code]){
            ProductCategory::firstOrCreate(['code'=>$code],['name'=>$name,'is_active'=>true]);
        }
        foreach([['Jar','JAR','jar'],['Litre','LTR','L'],['Piece','PCS','pcs']] as [$name,$code,$symbol]){
            Unit::firstOrCreate(['code'=>$code],['name'=>$name,'symbol'=>$symbol]);
        }

        JarType::firstOrCreate(['code'=>'AQ-JAR-20L'],['name'=>'Aquanic Reusable Water Jar 20L','capacity_litres'=>20,'replacement_value'=>0,'is_active'=>true]);

        foreach ([['WH-MAIN','Main Warehouse','warehouse'],['VEHICLE','Delivery Vehicle','vehicle'],['CUSTOMER','Customer Custody','customer'],['SUPPLIER','Supplier Location','supplier'],['DAMAGED','Damaged Stock','damaged'],['LOST','Lost Stock','lost']] as [$code,$name,$type]) {
            DB::table('inventory_locations')->updateOrInsert(['code'=>$code],['name'=>$name,'location_type'=>$type,'is_active'=>true,'updated_at'=>now(),'created_at'=>now()]);
        }

        DB::table('financial_years')->updateOrInsert(
            ['code'=>'FY2026-27'],
            ['starts_on'=>'2026-04-01','ends_on'=>'2027-03-31','status'=>'open','updated_at'=>now(),'created_at'=>now()]
        );

        $email=env('AQUANIC_ADMIN_EMAIL'); $password=env('AQUANIC_ADMIN_PASSWORD');
        if($email && $password){
            $admin=User::firstOrCreate(['email'=>$email],[
                'name'=>env('AQUANIC_ADMIN_NAME','Aquanic Super Admin'),
                'password'=>Hash::make($password),'status'=>'active',
            ]);
            $admin->roles()->syncWithoutDetaching([Role::where('code','super_admin')->value('id')]);
        }
    }
}