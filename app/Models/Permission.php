<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class Permission extends Model
{
    protected $fillable=['name','code','module','description'];
    public function roles() { return $this->belongsToMany(Role::class)->withTimestamps(); }
    public function users() { return $this->belongsToMany(User::class)->withTimestamps(); }
}