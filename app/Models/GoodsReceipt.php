<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class GoodsReceipt extends Model
{
    protected $fillable=['receipt_number','purchase_order_id','location_id','received_by','received_at','supplier_delivery_note','notes'];
    protected function casts(): array { return ['received_at'=>'datetime']; }
    public function items(){return $this->hasMany(GoodsReceiptItem::class);}
    public function purchaseOrder(){return $this->belongsTo(PurchaseOrder::class);}
}