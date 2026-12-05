<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class ProductPrice extends Model
{
    protected $fillable=['product_id','price','valid_from','valid_until','is_tax_inclusive'];
    protected function casts(): array { return ['price'=>'decimal:2','valid_from'=>'date','valid_until'=>'date','is_tax_inclusive'=>'boolean']; }
    public function product() { return $this->belongsTo(Product::class); }
}