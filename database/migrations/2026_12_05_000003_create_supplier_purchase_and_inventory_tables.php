<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void
    {
        Schema::create('suppliers',function(Blueprint $t){
            $t->id();$t->string('code',24)->unique();$t->string('name',160);$t->string('contact_person',120)->nullable();
            $t->string('phone',20)->nullable()->index();$t->string('email')->nullable();$t->string('gstin',15)->nullable()->index();
            $t->text('address')->nullable();$t->decimal('opening_balance',14,2)->default(0);
            $t->enum('status',['active','inactive'])->default('active')->index();$t->timestamps();
        });
        Schema::create('inventory_locations',function(Blueprint $t){
            $t->id();$t->string('code',40)->unique();$t->string('name',120);
            $t->enum('location_type',['warehouse','vehicle','customer','supplier','damaged','lost','other'])->default('warehouse');
            $t->boolean('is_active')->default(true);$t->timestamps();
        });
        Schema::create('purchase_orders',function(Blueprint $t){
            $t->id();$t->string('order_number',32)->unique();$t->foreignId('supplier_id')->constrained()->restrictOnDelete();
            $t->foreignId('created_by')->constrained('users')->restrictOnDelete();
            $t->enum('status',['draft','approved','partially_received','received','cancelled'])->default('draft')->index();
            $t->date('order_date');$t->date('expected_date')->nullable();$t->string('supplier_reference',80)->nullable();
            $t->decimal('subtotal',14,2)->default(0);$t->decimal('tax_total',14,2)->default(0);$t->decimal('grand_total',14,2)->default(0);
            $t->text('notes')->nullable();$t->timestamps();$t->index(['supplier_id','order_date']);
        });
        Schema::create('purchase_order_items',function(Blueprint $t){
            $t->id();$t->foreignId('purchase_order_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete();$t->decimal('quantity',14,3);
            $t->decimal('received_quantity',14,3)->default(0);$t->decimal('unit_cost',14,4);
            $t->decimal('tax_rate',7,4)->default(0);$t->decimal('line_total',14,2)->default(0);
            $t->timestamps();$t->index(['purchase_order_id','product_id']);
        });
        Schema::create('goods_receipts',function(Blueprint $t){
            $t->id();$t->string('receipt_number',32)->unique();$t->foreignId('purchase_order_id')->constrained()->restrictOnDelete();
            $t->foreignId('location_id')->constrained('inventory_locations')->restrictOnDelete();
            $t->foreignId('received_by')->constrained('users')->restrictOnDelete();$t->dateTime('received_at');
            $t->string('supplier_delivery_note',80)->nullable();$t->text('notes')->nullable();$t->timestamps();
            $t->index(['purchase_order_id','received_at']);
        });
        Schema::create('goods_receipt_items',function(Blueprint $t){
            $t->id();$t->foreignId('goods_receipt_id')->constrained()->cascadeOnDelete();
            $t->foreignId('purchase_order_item_id')->constrained()->restrictOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete();$t->decimal('quantity',14,3);
            $t->decimal('unit_cost',14,4);$t->timestamps();$t->unique(['goods_receipt_id','purchase_order_item_id']);
        });
        Schema::create('stock_balances',function(Blueprint $t){
            $t->id();$t->foreignId('location_id')->constrained('inventory_locations')->restrictOnDelete();
            $t->foreignId('product_id')->constrained()->restrictOnDelete();$t->decimal('quantity',16,3)->default(0);
            $t->decimal('average_unit_cost',14,4)->default(0);$t->timestamps();$t->unique(['location_id','product_id']);
        });
        Schema::create('stock_movements',function(Blueprint $t){
            $t->id();$t->string('movement_number',48)->unique();$t->foreignId('product_id')->constrained()->restrictOnDelete();
            $t->foreignId('from_location_id')->nullable()->constrained('inventory_locations')->restrictOnDelete();
            $t->foreignId('to_location_id')->nullable()->constrained('inventory_locations')->restrictOnDelete();
            $t->enum('movement_type',['receipt','issue','transfer','adjustment','sale','return'])->index();
            $t->decimal('quantity',16,3);$t->decimal('unit_cost',14,4)->default(0);
            $t->string('reference_type',60)->nullable();$t->unsignedBigInteger('reference_id')->nullable();
            $t->foreignId('created_by')->constrained('users')->restrictOnDelete();$t->dateTime('occurred_at');
            $t->json('metadata')->nullable();$t->timestamps();$t->index(['reference_type','reference_id']);
        });
    }
    public function down(): void
    {
        foreach(['stock_movements','stock_balances','goods_receipt_items','goods_receipts','purchase_order_items','purchase_orders','inventory_locations','suppliers'] as $table) Schema::dropIfExists($table);
    }
};