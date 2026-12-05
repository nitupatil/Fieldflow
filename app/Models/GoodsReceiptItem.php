<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class GoodsReceiptItem extends Model
{
    protected $fillable=['goods_receipt_id','purchase_order_item_id','product_id','quantity','unit_cost'];
    protected function casts(): array { return ['quantity'=>'decimal:3','unit_cost'=>'decimal:4']; }
}