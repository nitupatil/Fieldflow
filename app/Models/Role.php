<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class Role extends Model
{
    protected $fillable=['name','code','description','is_system'];
    protected function casts(): array { return ['is_system'=>'boolean']; }
    public function users() { return $this->belongsToMany(User::class)->withTimestamps(); }
    public function permissions() { return $this->belongsToMany(Permission::class)->withTimestamps(); }
}