<?php
namespace Tests\Feature;
use App\Models\Customer;
use App\Models\InventoryLocation;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductPrice;
use App\Models\Role;
use App\Models\StockBalance;
use App\Models\Unit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
class OrderReservationTest extends TestCase
{
    use RefreshDatabase;
    public function test_confirmed_order_reserves_stock_and_cancellation_releases_it(): void
    {
        $this->seed();
        $user=User::create(['name'=>'Test Admin','email'=>'admin@example.test','password'=>bcrypt('test-password'),'status'=>'active']);
        $user->roles()->attach(Role::where('code','super_admin')->value('id'));
        $customer=Customer::create(['code'=>'CUS-TEST-1','name'=>'Test Customer','customer_type'=>'individual','phone'=>'9000000000','status'=>'active']);
        $unit=Unit::where('code','JAR')->firstOrFail();
        $product=Product::create(['sku'=>'AQ-20L','name'=>'Aquanic 20L Water','unit_id'=>$unit->id,'product_type'=>'water','track_inventory'=>true,'is_returnable'=>true,'status'=>'active']);
        ProductPrice::create(['product_id'=>$product->id,'price'=>50,'valid_from'=>today(),'is_tax_inclusive'=>false]);
        $warehouse=InventoryLocation::where('code','WH-MAIN')->firstOrFail();
        StockBalance::create(['location_id'=>$warehouse->id,'product_id'=>$product->id,'quantity'=>10,'average_unit_cost'=>10]);

        $this->actingAs($user,'sanctum');
        $create=$this->postJson('/api/v1/orders',[
            'customer_id'=>$customer->id,'source'=>'admin',
            'items'=>[['product_id'=>$product->id,'quantity'=>3]],
        ])->assertCreated()->assertJsonPath('status','draft');
        $orderId=$create->json('id');

        $this->postJson("/api/v1/orders/{$orderId}/confirm")->assertOk()->assertJsonPath('status','confirmed');
        $this->assertDatabaseHas('stock_reservations',['order_id'=>$orderId,'product_id'=>$product->id,'quantity'=>3,'status'=>'active']);

        $this->postJson("/api/v1/orders/{$orderId}/cancel",['reason'=>'Customer changed mind'])
            ->assertOk()->assertJsonPath('status','cancelled');
        $this->assertDatabaseHas('stock_reservations',['order_id'=>$orderId,'status'=>'released']);
        $this->assertDatabaseHas('stock_balances',['location_id'=>$warehouse->id,'product_id'=>$product->id,'quantity'=>10]);
    }
}