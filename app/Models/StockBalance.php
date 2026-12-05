<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class StockBalance extends Model
{
    protected $fillable=['location_id','product_id','quantity','average_unit_cost'];
    protected function casts(): array { return ['quantity'=>'decimal:3','average_unit_cost'=>'decimal:4']; }
    public function location(){return $this->belongsTo(InventoryLocation::class,'location_id');}
    public function product(){return $this->belongsTo(Product::class);}
}