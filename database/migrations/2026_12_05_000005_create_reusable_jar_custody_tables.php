<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void
    {
        Schema::create('jar_types',function(Blueprint $t){
            $t->id();$t->string('code',40)->unique();$t->string('name',100);$t->decimal('capacity_litres',8,2);
            $t->decimal('replacement_value',12,2)->default(0);$t->boolean('is_active')->default(true);$t->timestamps();
        });
        Schema::create('jar_balances',function(Blueprint $t){
            $t->id();$t->foreignId('jar_type_id')->constrained()->restrictOnDelete();
            $t->string('holder_type',24);$t->unsignedBigInteger('holder_id')->nullable();$t->string('holder_key',80);
            $t->enum('condition',['filled','empty','damaged','lost'])->index();$t->unsignedInteger('quantity')->default(0);
            $t->timestamps();$t->unique(['jar_type_id','holder_key','condition']);
            $t->index(['holder_type','holder_id']);
        });
        Schema::create('jar_movements',function(Blueprint $t){
            $t->id();$t->string('movement_number',36)->unique();$t->foreignId('jar_type_id')->constrained()->restrictOnDelete();
            $t->string('from_holder_type',24);$t->unsignedBigInteger('from_holder_id')->nullable();$t->string('from_holder_key',80);
            $t->string('to_holder_type',24);$t->unsignedBigInteger('to_holder_id')->nullable();$t->string('to_holder_key',80);
            $t->enum('condition',['filled','empty','damaged','lost']);$t->unsignedInteger('quantity');
            $t->string('reason',80)->nullable();$t->string('reference_type',60)->nullable();$t->unsignedBigInteger('reference_id')->nullable();
            $t->foreignId('created_by')->constrained('users')->restrictOnDelete();$t->timestamp('occurred_at');$t->timestamps();
            $t->index(['reference_type','reference_id']);$t->index(['from_holder_key','to_holder_key']);
        });
    }
    public function down(): void{foreach(['jar_movements','jar_balances','jar_types'] as $table)Schema::dropIfExists($table);}
};