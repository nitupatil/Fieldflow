<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class OrderItem extends Model
{
    protected $fillable=['order_id','product_id','quantity','dispatched_quantity','unit_price','tax_rate','discount_amount','line_total'];
    protected function casts(): array{return ['quantity'=>'decimal:3','dispatched_quantity'=>'decimal:3','unit_price'=>'decimal:2','tax_rate'=>'decimal:4','discount_amount'=>'decimal:2','line_total'=>'decimal:2'];}
    public function product(){return $this->belongsTo(Product::class);}
    public function order(){return $this->belongsTo(Order::class);}
}