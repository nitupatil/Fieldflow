<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;
class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;
    protected $fillable = ['name','email','phone','password','status','last_login_at'];
    protected $hidden = ['password','remember_token'];
    protected function casts(): array { return ['email_verified_at'=>'datetime','last_login_at'=>'datetime','password'=>'hashed']; }
    public function roles() { return $this->belongsToMany(Role::class)->withTimestamps(); }
    public function directPermissions() { return $this->belongsToMany(Permission::class)->withTimestamps(); }
    public function hasRole(string $role): bool { return $this->roles()->where('code',$role)->exists(); }
    public function hasPermission(string $permission): bool {
        if ($this->hasRole('super_admin')) return true;
        return $this->directPermissions()->where('code',$permission)->exists()
            || $this->roles()->whereHas('permissions',fn($q)=>$q->where('code',$permission))->exists();
    }
}