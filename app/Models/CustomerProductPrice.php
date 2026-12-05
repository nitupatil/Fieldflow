<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class CustomerProductPrice extends Model
{
    protected $fillable=['customer_id','product_id','unit_price','valid_from','valid_until'];
    protected function casts(): array { return ['unit_price'=>'decimal:2','valid_from'=>'date','valid_until'=>'date']; }
    public function customer() { return $this->belongsTo(Customer::class); }
    public function product() { return $this->belongsTo(Product::class); }
}