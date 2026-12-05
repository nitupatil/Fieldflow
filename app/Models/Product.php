<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class Product extends Model
{
    protected $fillable=['sku','name','category_id','unit_id','product_type','hsn_code','description','track_inventory','is_returnable','status'];
    protected function casts(): array { return ['track_inventory'=>'boolean','is_returnable'=>'boolean']; }
    public function category() { return $this->belongsTo(ProductCategory::class,'category_id'); }
    public function unit() { return $this->belongsTo(Unit::class); }
    public function prices() { return $this->hasMany(ProductPrice::class); }
    public function customerPrices() { return $this->hasMany(CustomerProductPrice::class); }
}