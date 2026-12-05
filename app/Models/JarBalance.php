<?php
namespace App\Models;
use Illuminate\Database\Eloquent\Model;
class JarBalance extends Model
{
    protected $fillable=['jar_type_id','holder_type','holder_id','holder_key','condition','quantity'];
    protected function casts():array{return ['quantity'=>'integer'];}
    public function jarType(){return $this->belongsTo(JarType::class);}
}