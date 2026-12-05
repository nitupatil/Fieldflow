<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void
    {
        Schema::create('orders',function(Blueprint $t){
            $t->id();$t->string('order_number',36)->unique();$t->foreignId('customer_id')->constrained()->restrictOnDelete();
            $t->foreignId('customer_address_id')->nullable()->constrained('customer_addresses')->nullOnDelete();
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->enum('source',['admin','whatsapp','phone','walk_in','other'])->default('admin')->index();
            $t->enum('status',['draft','confirmed','partially_dispatched','dispatched','delivered','cancelled'])->default('draft')->index();
            $t->enum('payment_status',['unpaid','partially_paid','paid','refunded'])->default('unpaid')->index();
            $t->dateTime('ordered_at');$t->date('delivery_date')->nullable()->index();
            $t->decimal('subtotal',14,2)->default(0);$t->decimal('discount_total',14,2)->default(0);
            $t->decimal('tax_total',14,2)->default(0);$t->decimal('grand_total',14,2)->default(0);
            $t->text('customer_note')->nullable();$t->text('internal_note')->nullable();
            $t->timestamps();$t->index(['customer_id','ordered_at']);
        });
        Schema::create('order_items',function(Blueprint $t){
            $t->id();$t->foreignId('order_id')->constrained()->cascadeOnDelete();$t->foreignId('product_id')->constrained()->restrictOnDelete();
            $t->decimal('quantity',14,3);$t->decimal('dispatched_quantity',14,3)->default(0);
            $t->decimal('unit_price',14,2);$t->decimal('tax_rate',7,4)->default(0);
            $t->decimal('discount_amount',14,2)->default(0);$t->decimal('line_total',14,2);
            $t->timestamps();$t->index(['order_id','product_id']);
        });
        Schema::create('order_status_history',function(Blueprint $t){
            $t->id();$t->foreignId('order_id')->constrained()->cascadeOnDelete();
            $t->string('from_status',32)->nullable();$t->string('to_status',32);
            $t->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $t->text('note')->nullable();$t->timestamp('changed_at');$t->timestamps();$t->index(['order_id','changed_at']);
        });
        Schema::create('stock_reservations',function(Blueprint $t){
            $t->id();$t->foreignId('order_id')->constrained()->cascadeOnDelete();
            $t->foreignId('order_item_id')->constrained()->cascadeOnDelete();$t->foreignId('product_id')->constrained()->restrictOnDelete();
            $t->foreignId('location_id')->constrained('inventory_locations')->restrictOnDelete();
            $t->decimal('quantity',14,3);$t->enum('status',['active','consumed','released'])->default('active')->index();
            $t->timestamp('reserved_at');$t->timestamp('released_at')->nullable();$t->timestamps();
            $t->index(['product_id','location_id','status']);
        });
    }
    public function down(): void
    {
        foreach(['stock_reservations','order_status_history','order_items','orders'] as $table)Schema::dropIfExists($table);
    }
};