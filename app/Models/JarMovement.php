<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class JarMovement extends Model
{
    protected $fillable=['movement_number','jar_type_id','from_holder_type','from_holder_id','from_holder_key','to_holder_type','to_holder_id','to_holder_key','condition','quantity','reason','reference_type','reference_id','created_by','occurred_at'];
    protected function casts():array{return ['quantity'=>'integer','occurred_at'=>'datetime'];}
}