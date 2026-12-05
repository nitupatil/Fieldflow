<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class InventoryLocation extends Model
{
    protected $fillable=['code','name','location_type','is_active'];
    protected function casts(): array { return ['is_active'=>'boolean']; }
    public function stockBalances(){return $this->hasMany(StockBalance::class,'location_id');}
}