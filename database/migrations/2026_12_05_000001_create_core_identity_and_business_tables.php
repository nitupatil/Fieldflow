<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
public function up(): void {
Schema::create('users',function(Blueprint $t){$t->id();$t->string('name',120);$t->string('email')->unique();$t->string('phone',20)->nullable()->index();$t->timestamp('email_verified_at')->nullable();$t->string('password');$t->enum('status',['active','inactive','suspended'])->default('active')->index();$t->timestamp('last_login_at')->nullable();$t->rememberToken();$t->timestamps();});
Schema::create('roles',function(Blueprint $t){$t->id();$t->string('name',80);$t->string('code',80)->unique();$t->string('description')->nullable();$t->boolean('is_system')->default(false);$t->timestamps();});
Schema::create('permissions',function(Blueprint $t){$t->id();$t->string('name',120);$t->string('code',120)->unique();$t->string('module',80)->index();$t->string('description')->nullable();$t->timestamps();});
Schema::create('role_user',function(Blueprint $t){$t->foreignId('role_id')->constrained()->cascadeOnDelete();$t->foreignId('user_id')->constrained()->cascadeOnDelete();$t->primary(['role_id','user_id']);$t->timestamps();});
Schema::create('permission_role',function(Blueprint $t){$t->foreignId('permission_id')->constrained()->cascadeOnDelete();$t->foreignId('role_id')->constrained()->cascadeOnDelete();$t->primary(['permission_id','role_id']);$t->timestamps();});
Schema::create('permission_user',function(Blueprint $t){$t->foreignId('permission_id')->constrained()->cascadeOnDelete();$t->foreignId('user_id')->constrained()->cascadeOnDelete();$t->primary(['permission_id','user_id']);$t->timestamps();});
Schema::create('business_settings',function(Blueprint $t){$t->id();$t->string('key',120)->unique();$t->json('value')->nullable();$t->string('group',80)->default('general')->index();$t->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();$t->timestamps();});
Schema::create('financial_years',function(Blueprint $t){$t->id();$t->string('code',20)->unique();$t->date('starts_on');$t->date('ends_on');$t->enum('status',['draft','open','closed'])->default('open')->index();$t->timestamps();$t->unique(['starts_on','ends_on']);});
Schema::create('personal_access_tokens',function(Blueprint $t){$t->id();$t->morphs('tokenable');$t->string('name');$t->string('token',64)->unique();$t->text('abilities')->nullable();$t->timestamp('last_used_at')->nullable();$t->timestamp('expires_at')->nullable()->index();$t->timestamps();});
}
public function down(): void {foreach(['personal_access_tokens','financial_years','business_settings','permission_user','permission_role','role_user','permissions','roles','users'] as $table) Schema::dropIfExists($table);}
};