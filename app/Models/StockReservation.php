<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class StockReservation extends Model
{
    protected $fillable=['order_id','order_item_id','product_id','location_id','quantity','status','reserved_at','released_at'];
    protected function casts(): array{return ['quantity'=>'decimal:3','reserved_at'=>'datetime','released_at'=>'datetime'];}
}