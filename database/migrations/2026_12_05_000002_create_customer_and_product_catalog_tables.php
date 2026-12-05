<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void
    {
        Schema::create('customers', function (Blueprint $t) {
            $t->id(); $t->string('code',24)->unique(); $t->string('name',160);
            $t->enum('customer_type',['individual','business'])->default('individual');
            $t->string('phone',20)->index(); $t->string('whatsapp_phone',20)->nullable()->index();
            $t->string('email')->nullable(); $t->string('gstin',15)->nullable()->index();
            $t->enum('status',['active','inactive','blocked'])->default('active')->index();
            $t->text('notes')->nullable(); $t->timestamps();
        });
        Schema::create('customer_addresses', function (Blueprint $t) {
            $t->id(); $t->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $t->string('label',60)->default('Home'); $t->string('contact_name',120)->nullable();
            $t->string('phone',20)->nullable(); $t->string('address_line1',255); $t->string('address_line2',255)->nullable();
            $t->string('landmark',160)->nullable(); $t->string('area',120)->nullable();
            $t->string('city',100)->default('Pune'); $t->string('district',100)->nullable();
            $t->string('state',100)->default('Maharashtra'); $t->string('postal_code',12)->nullable();
            $t->decimal('latitude',10,7)->nullable(); $t->decimal('longitude',10,7)->nullable();
            $t->boolean('is_default')->default(false); $t->text('delivery_instructions')->nullable();
            $t->timestamps(); $t->index(['customer_id','is_default']);
        });
        Schema::create('product_categories', function (Blueprint $t) {
            $t->id(); $t->string('name',100); $t->string('code',40)->unique();
            $t->boolean('is_active')->default(true); $t->timestamps();
        });
        Schema::create('units', function (Blueprint $t) {
            $t->id(); $t->string('name',60); $t->string('code',12)->unique();
            $t->string('symbol',12)->nullable(); $t->timestamps();
        });
        Schema::create('products', function (Blueprint $t) {
            $t->id(); $t->string('sku',50)->unique(); $t->string('name',160);
            $t->foreignId('category_id')->nullable()->constrained('product_categories')->nullOnDelete();
            $t->foreignId('unit_id')->constrained('units')->restrictOnDelete();
            $t->enum('product_type',['water','jar','service','other'])->default('water');
            $t->string('hsn_code',12)->nullable(); $t->text('description')->nullable();
            $t->boolean('track_inventory')->default(true); $t->boolean('is_returnable')->default(false);
            $t->enum('status',['active','inactive'])->default('active')->index(); $t->timestamps();
            $t->index(['category_id','status']);
        });
        Schema::create('product_prices', function (Blueprint $t) {
            $t->id(); $t->foreignId('product_id')->constrained()->cascadeOnDelete();
            $t->decimal('price',12,2); $t->date('valid_from'); $t->date('valid_until')->nullable();
            $t->boolean('is_tax_inclusive')->default(false); $t->timestamps();
            $t->unique(['product_id','valid_from']); $t->index(['product_id','valid_until']);
        });
        Schema::create('customer_product_prices', function (Blueprint $t) {
            $t->id(); $t->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $t->foreignId('product_id')->constrained()->cascadeOnDelete();
            $t->decimal('unit_price',12,2); $t->date('valid_from'); $t->date('valid_until')->nullable();
            $t->timestamps(); $t->unique(['customer_id','product_id','valid_from']);
            $t->index(['customer_id','product_id','valid_until']);
        });
    }
    public function down(): void
    {
        foreach (['customer_product_prices','product_prices','products','units','product_categories','customer_addresses','customers'] as $table) Schema::dropIfExists($table);
    }
};