<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class StockMovement extends Model
{
    protected $fillable=['movement_number','product_id','from_location_id','to_location_id','movement_type','quantity','unit_cost','reference_type','reference_id','created_by','occurred_at','metadata'];
    protected function casts(): array { return ['quantity'=>'decimal:3','unit_cost'=>'decimal:4','occurred_at'=>'datetime','metadata'=>'array']; }
}