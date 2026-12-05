<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class ProductCategory extends Model
{
    protected $fillable=['name','code','is_active'];
    protected function casts(): array { return ['is_active'=>'boolean']; }
    public function products() { return $this->hasMany(Product::class,'category_id'); }
}